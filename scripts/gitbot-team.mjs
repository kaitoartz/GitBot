#!/usr/bin/env node
// Bootstrap (or re-sync) a GitBot team from a preset + a probed Magpie catalog.
//
//   node scripts/gitbot-team.mjs --preset scripts/presets/team-webapp.json
//   node scripts/gitbot-team.mjs --preset ... --apply --url http://127.0.0.1:3000
//
// Dry-run by default: prints the groups and bots it would write. --apply writes
// through GitBot's own REST API (so validation, agent files and ids stay normal).
//
// Idempotent: groups are matched by name and patched, bots by name and patched.
// Re-running after a new `magpie-catalog --probe` re-selects models from the ids
// that answer today, so a stale or dead model never stays in a group.

import { existsSync, readFileSync } from "fs";
import { resolve } from "path";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const PRESET = resolve(value("preset", "scripts/presets/team-webapp.json"));
const CATALOG = resolve(value("catalog", "docs/magpie-models.json"));
const BASE = value("url", process.env.GITBOT_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
const APPLY = flag("apply");
const GROUPS_ONLY = flag("groups-only");
const ALLOW_MISSING = flag("allow-missing-skills");

function loadJson(file, what) {
  if (!existsSync(file)) {
    console.error(`Missing ${what}: ${file}`);
    if (what === "catalog") console.error("Run: node scripts/magpie-catalog.mjs --probe");
    process.exit(1);
  }
  return JSON.parse(readFileSync(file, "utf-8"));
}

const preset = loadJson(PRESET, "preset");
const catalog = loadJson(CATALOG, "catalog");
if (!catalog.probed) {
  console.error("Catalog has no probe results. Run: node scripts/magpie-catalog.mjs --probe");
  process.exit(1);
}

const provider = preset.provider ?? "magpie";
const working = (catalog.models ?? []).filter(
  (m) => m.probed === true && typeof m.id === "string" && !m.id.startsWith("group/"),
);

function safeRegex(src) {
  try {
    return new RegExp(src, "i");
  } catch {
    console.warn(`  bad pattern, ignored: ${src}`);
    return null;
  }
}

function laneRank(id) {
  // Magpie's own `auto/` ids are routing groups with their own failover, so a
  // group entry that points at one is already resilient. Prefer them first.
  return id.startsWith("auto/") ? 0 : id.startsWith("alibabacloud/") ? 1 : 2;
}

/** Same display name in two gateway lanes is the same upstream model: one entry
 *  is enough, and it keeps the failover list diverse instead of three clones. */
function canonical(m) {
  return String(m.name ?? m.id)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

function selectModels(spec) {
  const exclude = spec.exclude ? safeRegex(spec.exclude) : null;
  const pool = working.filter((m) => !(exclude && exclude.test(m.id)));
  const picked = [];
  const seen = new Set();

  // Lab mode: every model that answered the probe, nothing curated. Used by a
  // "test all working models" bot, not by a role.
  if (spec.allWorking) {
    const limit = spec.max && spec.max > 0 ? spec.max : Infinity;
    for (const m of pool.sort((a, b) => laneRank(a.id) - laneRank(b.id) || a.id.localeCompare(b.id))) {
      if (picked.length >= limit) break;
      picked.push(m.id);
    }
    return picked.map((id) => `${provider}/${id}`);
  }

  const perPattern = spec.perPattern ?? 2;
  const paidMax = spec.max ?? 6;

  for (const pattern of spec.prefer ?? []) {
    if (picked.length >= paidMax) break;
    const re = safeRegex(pattern);
    if (!re) continue;
    const matches = pool
      .filter((m) => re.test(m.id))
      .sort((a, b) => laneRank(a.id) - laneRank(b.id) || a.id.localeCompare(b.id));
    let taken = 0;
    for (const m of matches) {
      if (taken >= perPattern) break;
      const key = canonical(m);
      if (seen.has(key)) continue;
      seen.add(key);
      picked.push(m.id);
      taken += 1;
      if (picked.length >= paidMax) break;
    }
  }

  const min = spec.min ?? 1;
  if (picked.length < min) {
    const fill = pool
      .filter((m) => !seen.has(canonical(m)))
      .filter((m) => spec.allowFreeFallback || !/(^|\/)free|:free$/i.test(m.id))
      .sort(
        (a, b) =>
          laneRank(a.id) - laneRank(b.id) ||
          Number(!!b.reasoning) - Number(!!a.reasoning) ||
          a.id.localeCompare(b.id),
      );
    for (const m of fill) {
      if (picked.length >= (spec.max ?? 6) || picked.length >= min) break;
      seen.add(canonical(m));
      picked.push(m.id);
    }
  }

  // Free tail: safety net after every paid entry, never a reason to skip one.
  // Only trusted free lanes (opencode-zen-free + Magpie's own auto free ids);
  // third-party "free" routers are excluded by the preset.
  const fb = spec.freeFallback === false ? null : preset.freeFallback;
  if (fb) {
    const allow = fb.includeOnly ? safeRegex(fb.includeOnly) : null;
    const deny = fb.exclude ? safeRegex(fb.exclude) : null;
    // "Free" by lane (opencode-zen-free) or by id (`:free`, `-free`). This
    // keeps the tail free: a paid `auto/…` model must never slip in here.
    const trustedFree = (id) =>
      /^opencode-zen-free\//i.test(id) || /:free$/i.test(id) || /-free$/i.test(id);
    const fbPool = working.filter(
      (m) =>
        (!allow || allow.test(m.id)) &&
        !(deny && deny.test(m.id)) &&
        (fb.onlyTrustedFree === false || trustedFree(m.id)),
    );
    const count = fb.count ?? 5;
    let added = 0;
    for (const pattern of fb.prefer ?? []) {
      if (added >= count) break;
      const re = safeRegex(pattern);
      if (!re) continue;
      const match = fbPool.find((m) => re.test(m.id) && !seen.has(canonical(m)));
      if (!match) continue;
      seen.add(canonical(match));
      picked.push(match.id);
      added += 1;
    }
    if (added < count) {
      const rest = fbPool
        .filter((m) => !seen.has(canonical(m)))
        .sort((a, b) => laneRank(a.id) - laneRank(b.id) || a.id.localeCompare(b.id));
      for (const m of rest) {
        if (added >= count) break;
        seen.add(canonical(m));
        picked.push(m.id);
        added += 1;
      }
    }
  }

  return picked.map((id) => `${provider}/${id}`);
}

// --- HTTP -----------------------------------------------------------------

async function api(path, init) {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const text = await res.text();
  let body;
  try {
    body = text ? JSON.parse(text) : {};
  } catch {
    body = { raw: text };
  }
  if (!res.ok) {
    const detail = body?.error ?? body?.message ?? text.slice(0, 200);
    throw new Error(`${init?.method ?? "GET"} ${path} -> HTTP ${res.status}: ${detail}`);
  }
  return body;
}

async function main() {
  console.log(`preset : ${PRESET}`);
  console.log(`catalog: ${CATALOG} (${working.length} working models)`);
  console.log(`api    : ${BASE}${APPLY ? "" : "  [dry-run]"}`);

  const { groups: existingGroups = [] } = await api("/routing-groups");
  const { bots: existingBots = [] } = await api("/bots");
  const skillsRes = await api(`/skills?repoPath=${encodeURIComponent(preset.repoPath ?? "")}`);
  const skillByName = new Map((skillsRes.skills ?? []).map((s) => [s.name, s.id]));

  const missingSkills = new Set();
  const resolvedBots = [];
  for (const bot of preset.bots ?? []) {
    const ids = [];
    for (const name of bot.skills ?? []) {
      const id = skillByName.get(name);
      if (!id) {
        missingSkills.add(name);
        continue;
      }
      ids.push(id);
    }
    resolvedBots.push({ ...bot, skillIds: ids });
  }
  if (missingSkills.size) {
    console.warn(`\nSkills not on disk: ${[...missingSkills].join(", ")}`);
    console.warn("Install them from Magpie > Library > Skills, then re-run.");
  }

  const plan = (preset.groups ?? []).map((spec) => ({
    spec,
    name: spec.name,
    models: selectModels(spec),
    existing: existingGroups.find((g) => g.name === spec.name),
  }));

  console.log("\nRouting groups");
  for (const g of plan) {
    console.log(`\n  ${g.name}  ${g.existing ? `(update ${g.existing.id.slice(0, 8)})` : "(new)"}`);
    if (!g.models.length) console.log("    !! no working model matched this role");
    for (const ref of g.models) console.log(`    - ${ref}`);
  }

  console.log("\nBots");
  for (const bot of resolvedBots) {
    const existing = existingBots.find((b) => b.name === bot.name);
    console.log(`\n  ${bot.emoji ?? ""} ${bot.name}  ${existing ? `(update ${existing.id.slice(0, 8)})` : "(new)"}`);
    console.log(`    group : ${bot.group}`);
    console.log(`    temp  : ${bot.temperature ?? "default"}`);
    console.log(`    skills: ${bot.skillIds.join(", ") || "none"}`);
  }

  if (missingSkills.size && !ALLOW_MISSING && !GROUPS_ONLY) {
    console.error("\nAborting: install the missing skills or pass --allow-missing-skills.");
    process.exit(1);
  }
  if (plan.some((g) => !g.models.length)) {
    console.error("\nAborting: a role group has no working models.");
    process.exit(1);
  }
  if (!APPLY) {
    console.log("\nDry-run. Re-run with --apply to write.");
    return;
  }

  const groupIdByName = new Map(existingGroups.map((g) => [g.name, g.id]));
  for (const g of plan) {
    const body = { name: g.name, models: g.models, onError: "rotate", source: null };
    if (g.existing) {
      await api(`/routing-groups/${encodeURIComponent(g.existing.id)}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      console.log(`  updated group ${g.name} (${g.models.length} models)`);
    } else {
      const created = await api("/routing-groups", { method: "POST", body: JSON.stringify(body) });
      groupIdByName.set(g.name, created.group.id);
      console.log(`  created group ${g.name} (${g.models.length} models)`);
    }
  }

  const botIdByName = new Map(existingBots.map((b) => [b.name, b.id]));

  // Groups-only: bots are left untouched (their model refs already point at
  // the groups by id). Used when the preset must not overwrite bot config.
  if (GROUPS_ONLY) {
    console.log("\nDone (groups only; bots untouched).");
    return;
  }

  for (const bot of resolvedBots) {
    const groupId = groupIdByName.get(bot.group);
    if (!groupId) throw new Error(`No group id for "${bot.group}"`);
    const body = {
      name: bot.name,
      emoji: bot.emoji,
      description: bot.description,
      instructions: [preset.context, bot.instructions].filter(Boolean).join("\n\n"),
      agent: "opencode",
      repoPath: preset.repoPath,
      model: `group:${groupId}`,
      permissionMode: "ask-permissions",
      skills: bot.skillIds,
      temperature: bot.temperature,
      ...(bot.tools ? { tools: bot.tools } : {}),
      ...(bot.allowedTools ? { allowedTools: bot.allowedTools } : {}),
    };
    const id = botIdByName.get(bot.name);
    if (id) {
      await api(`/bots/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(body) });
      console.log(`  updated bot ${bot.name}`);
    } else {
      const created = await api("/bots", { method: "POST", body: JSON.stringify(body) });
      botIdByName.set(bot.name, created.bot.id);
      console.log(`  created bot ${bot.name}`);
    }
  }
  // Point an existing bot (one this preset does not own) at one of its groups.
  // Used for the "all working models" lab bot.
  for (const r of preset.repoint ?? []) {
    const id = botIdByName.get(r.bot);
    const groupId = groupIdByName.get(r.group);
    if (!id || !groupId) {
      console.log(`  skipped repoint ${r.bot} -> ${r.group} (missing bot or group)`);
      continue;
    }
    await api(`/bots/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify({ model: `group:${groupId}` }),
    });
    console.log(`  repointed bot ${r.bot} -> ${r.group}`);
  }
  console.log("\nDone.");
}

main().catch((err) => {
  console.error(`\n${err.message ?? err}`);
  process.exit(1);
});
#!/usr/bin/env node
// Export Magpie's live model list, optionally probing which ids answer right now.
//
//   node scripts/magpie-catalog.mjs                 # list only
//   node scripts/magpie-catalog.mjs --probe         # + 1-token probe per model
//   node scripts/magpie-catalog.mjs --probe --only-free
//
// Writes docs/magpie-models.json (machine) and docs/MAGPIE-MODELS.md (human).
// No deps: plain fetch, Node 20+.
//
// URL/key resolution, in order: --url/--key, GITBOT_MAGPIE_URL/KEY,
// ~/.config/opencode/opencode.json(.jsonc) provider.magpie.options.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { homedir } from "os";
import { dirname, join, resolve } from "path";

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const PROVIDER = value("provider", "magpie");
const CONCURRENCY = Math.max(1, Number(value("concurrency", 8)));
const TIMEOUT_MS = Math.max(1000, Number(value("timeout", 20000)));
const OUT_JSON = resolve(value("json", "docs/magpie-models.json"));
const OUT_MD = resolve(value("md", "docs/MAGPIE-MODELS.md"));
// Probe results live in their own file, written only on --probe, so a later
// --apply (which rewrites the catalog docs) can never clobber them.
const PROBE_CACHE = resolve(value("probe-cache", "docs/magpie-probe.json"));

// --apply pushes the probed-working models into a GitBot routing group, so a
// 200 from the probe lands in a group with no manual step. Reuses GitBot's own
// REST API (validation + ids stay normal).
const APPLY = flag("apply");
const WATCH = flag("watch");
const INTERVAL_MIN = Math.max(1, Number(value("interval", 60)) || 60);
const GITBOT_URL = (value("gitbot-url", process.env.GITBOT_URL ?? "http://127.0.0.1:3000")).replace(/\/+$/, "");
const WORKING_GROUP = value("group", "Magpie · auto working");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function fromOpencodeConfig() {
  const xdg = process.env.XDG_CONFIG_HOME;
  const dir = xdg ? join(xdg, "opencode") : join(homedir(), ".config", "opencode");
  for (const file of [join(dir, "opencode.json"), join(dir, "opencode.jsonc")]) {
    if (!existsSync(file)) continue;
    try {
      const text = readFileSync(file, "utf-8").replace(/^\s*\/\/.*$/gm, "").replace(/,\s*([}\]])/g, "$1");
      const cfg = JSON.parse(text);
      const opts = (cfg.provider?.[PROVIDER] ?? cfg.providers?.[PROVIDER])?.options ?? {};
      if (opts.baseURL) return { baseURL: opts.baseURL, apiKey: opts.apiKey };
    } catch {
      // Malformed config: fall through to the default URL.
    }
  }
  return {};
}

const cfg = fromOpencodeConfig();
const baseURL = (value("url", process.env.GITBOT_MAGPIE_URL ?? cfg.baseURL) ?? "").replace(/\/+$/, "");
const apiKey = value("key", process.env.GITBOT_MAGPIE_KEY ?? cfg.apiKey ?? "");
if (!baseURL) {
  console.error("No Magpie URL. Pass --url or set GITBOT_MAGPIE_URL.");
  process.exit(1);
}

const headers = { "content-type": "application/json", ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) };

const isFree = (id) => /(^|\/)free|:free$|\/free\b/i.test(id);
const laneOf = (id) => id.split("/")[0] || "(root)";

async function listModels() {
  const res = await fetch(`${baseURL}/models`, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) throw new Error(`GET /models -> HTTP ${res.status}`);
  const body = await res.json();
  const raw = Array.isArray(body) ? body : body.data ?? body.models ?? [];
  return raw
    .map((m) => (typeof m === "string" ? { id: m } : m))
    .filter((m) => m && typeof m.id === "string" && m.id)
    .map((m) => ({
      id: m.id,
      name: m.display_name ?? m.name ?? m.magpie_label ?? m.id,
      ownedBy: m.owned_by,
      reasoning: !!m.reasoning,
      reasoningLevels: m.reasoning_levels ?? [],
      context: m.context_window ?? m.context_length ?? m.max_input_tokens,
      maxOutput: m.max_output_tokens,
      modalities: m.modalities?.input ?? ["text"],
    }));
}

/** One tiny completion. 200 = the model answers today. */
async function probe(model) {
  if (flag("dry-probe")) return { ok: true, skipped: true };
  const started = Date.now();
  try {
    const res = await fetch(`${baseURL}/chat/completions`, {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "ping" }],
        max_tokens: 1,
        stream: false,
      }),
    });
    const ms = Date.now() - started;
    if (res.ok) return { ok: true, ms };
    let detail = "";
    try {
      const body = await res.json();
      detail = body?.error?.message ?? body?.message ?? JSON.stringify(body).slice(0, 200);
    } catch {
      detail = (await res.text().catch(() => "")).slice(0, 200);
    }
    return { ok: false, status: res.status, ms, error: detail };
  } catch (err) {
    return { ok: false, status: 0, ms: Date.now() - started, error: err?.name === "TimeoutError" ? "timeout" : String(err?.message ?? err) };
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

function mdCell(text) {
  return String(text ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}

function toMarkdown(models, probedAt) {
  const lanes = new Map();
  for (const m of models) {
    const lane = laneOf(m.id);
    if (!lanes.has(lane)) lanes.set(lane, []);
    lanes.get(lane).push(m);
  }
  const anyProbe = models.some((m) => m.probed !== undefined);
  const works = models.filter((m) => m.probed === true).length;
  const lines = [
    "# Magpie model catalog",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Source: \`${baseURL}/models\` · ${models.length} models · ${models.filter((m) => isFree(m.id)).length} free`,
    anyProbe ? `Probe: 1-token completion per model · ${works} answered${probedAt ? ` (${probedAt})` : ""}` : "Probe: not run (`--probe` to verify which answer today)",
    "",
    "| Lane | Models | Free | Working |",
    "| --- | ---: | ---: | ---: |",
  ];
  for (const [lane, list] of [...lanes.entries()].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(`| ${lane} | ${list.length} | ${list.filter((m) => isFree(m.id)).length} | ${anyProbe ? list.filter((m) => m.probed === true).length : "—"} |`);
  }
  for (const [lane, list] of [...lanes.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    lines.push("", `## ${lane}`, "");
    const header = anyProbe ? "| Model | Free | Reasoning | Working | Note |" : "| Model | Free | Reasoning | Context |";
    lines.push(header, anyProbe ? "| --- | :---: | :---: | :---: | --- |" : "| --- | :---: | :---: | ---: |");
    for (const m of list.sort((a, b) => Number(b.probed === true) - Number(a.probed === true) || a.id.localeCompare(b.id))) {
      const cells = [
        `\`${m.id}\``,
        isFree(m.id) ? "yes" : "",
        m.reasoning ? (m.reasoningLevels.join("/") || "yes") : "",
      ];
      if (anyProbe) {
        cells.push(m.probed === true ? "yes" : m.probed === false ? "no" : "?");
        cells.push(m.probeError ? mdCell(m.probeError).slice(0, 90) : "");
      } else {
        cells.push(m.context ? String(m.context) : "");
      }
      lines.push(`| ${cells.join(" | ")} |`);
    }
  }
  return `${lines.join("\n")}\n`;
}

/** Push every probed-ok model into a routing group on the GitBot server. */
async function applyWorkingGroup(models) {
  const working = models
    .filter((m) => m.probed === true && typeof m.id === "string" && !m.id.startsWith("group/"))
    // Magpie's own auto/ ids are routing groups with failover; prefer them first.
    .sort(
      (a, b) =>
        (a.id.startsWith("auto/") ? 0 : 1) - (b.id.startsWith("auto/") ? 0 : 1) ||
        a.id.localeCompare(b.id),
    )
    .map((m) => `${PROVIDER}/${m.id}`);

  if (working.length === 0) {
    console.error("No working models to apply.");
    return;
  }

  const api = async (path, init) => {
    const res = await fetch(`${GITBOT_URL}${path}`, {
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
      throw new Error(`${init?.method ?? "GET"} ${path} -> HTTP ${res.status}: ${(body?.error ?? body?.message ?? text).slice(0, 200)}`);
    }
    return body;
  };

  const { groups = [] } = await api("/routing-groups");
  const existing = groups.find((g) => g.name === WORKING_GROUP);
  const body = { name: WORKING_GROUP, models: working, onError: "rotate", source: null };
  if (existing) {
    await api(`/routing-groups/${encodeURIComponent(existing.id)}`, { method: "PATCH", body: JSON.stringify(body) });
    console.log(`  updated group "${WORKING_GROUP}" (${working.length} working models)`);
  } else {
    await api("/routing-groups", { method: "POST", body: JSON.stringify(body) });
    console.log(`  created group "${WORKING_GROUP}" (${working.length} working models)`);
  }
}

async function runOnce(forceProbe) {
  const models = await listModels();
  const target = flag("only-free") ? models.filter((m) => isFree(m.id)) : models;
  if (forceProbe || flag("probe")) {
    const results = await mapLimit(target, CONCURRENCY, (m) => probe(m.id));
    results.forEach((r, i) => {
      target[i].probed = r.ok;
      target[i].probeMs = r.ms;
      if (r.error) target[i].probeError = r.error;
      if (r.status) target[i].probeStatus = r.status;
    });
    console.log(`probed ${target.length}: ${target.filter((m) => m.probed).length} working`);
    mkdirSync(dirname(PROBE_CACHE), { recursive: true });
    writeFileSync(
      PROBE_CACHE,
      `${JSON.stringify({ generatedAt: new Date().toISOString(), models: target.map((m) => ({ id: m.id, probed: m.probed, probeError: m.probeError ?? null })) }, null, 2)}\n`,
    );
  } else if (APPLY && existsSync(PROBE_CACHE)) {
    // --apply sin --probe: reusar el último probe guardado en cache, así no hay
    // que golpear cada modelo de nuevo solo para refrescar un grupo.
    const prior = JSON.parse(readFileSync(PROBE_CACHE, "utf-8"));
    if (Array.isArray(prior.models)) {
      const byId = new Map(prior.models.map((m) => [m.id, m]));
      let reused = 0;
      for (const m of target) {
        const p = byId.get(m.id);
        if (p && typeof p.probed === "boolean") {
          m.probed = p.probed;
          if (p.probeError) m.probeError = p.probeError;
          reused++;
        }
      }
      console.log(`reused probe from ${PROBE_CACHE} (${reused} models)`);
    }
  }
  const out = {
    generatedAt: new Date().toISOString(),
    baseURL,
    provider: PROVIDER,
    probed: target.some((m) => m.probed === true),
    total: target.length,
    working: target.filter((m) => m.probed === true).length,
    free: target.filter((m) => isFree(m.id)).length,
    models: target,
  };
  mkdirSync(dirname(OUT_JSON), { recursive: true });
  // The markdown default (docs/MAGPIE-MODELS.md) is relative to the cwd; a
  // fresh project has no docs/ dir, so create its parent before writing.
  mkdirSync(dirname(OUT_MD), { recursive: true });
  writeFileSync(OUT_JSON, `${JSON.stringify(out, null, 2)}\n`);
  writeFileSync(OUT_MD, toMarkdown(target));
  console.log(`wrote ${OUT_JSON}`);
  console.log(`wrote ${OUT_MD}`);

  if (APPLY) {
    console.log(`\n--apply: pushing working models to GitBot (${GITBOT_URL})`);
    await applyWorkingGroup(target);
  }
}

async function main() {
  await runOnce(false);
  if (!WATCH) return;
  console.log(`\n--watch: re-probing + applying every ${INTERVAL_MIN}m (Ctrl+C to stop)`);
  process.on("SIGINT", () => {
    console.log("\n--watch stopped");
    process.exit(0);
  });
  // eslint-disable-next-line no-constant-condition
  while (true) {
    await sleep(INTERVAL_MIN * 60_000);
    try {
      await runOnce(true);
    } catch (e) {
      console.error(`watch cycle failed: ${e?.message ?? e}`);
    }
  }
}

main().catch((err) => {
  console.error(err?.message ?? err);
  process.exit(1);
});
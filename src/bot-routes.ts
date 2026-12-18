import {
  jsonOk,
  jsonError,
  readJsonBody,
  parseQuery,
  IRequest,
  IResponse,
  sessions,
} from "./server-common";
import {
  listBots,
  getBot,
  createBot,
  updateBot,
  deleteBot,
  listThreads,
  getThread,
  createThread,
  updateThread,
  deleteThread,
  botNeedsSetup,
  ensureSetupThread,
  setSetupStatus,
  isBotAgent,
  BOT_AGENTS,
  listPortableBots,
  type Bot,
} from "./bot-store";
import { existsSync, statSync } from "fs";
import { bootstrap } from "./bootstrap";
import { loadTranscript } from "./start-claude-code";
import { loadTranscript as loadCodexTranscript } from "./start-codex";
import {
  getSessionHistory as loadOpencodeHistory,
  getOpencodeClientForDir,
  revertSession as revertOpencodeSession,
  unrevertSession as unrevertOpencodeSession,
} from "./start-opencode";
import { buildSessionReport, loadHistoricalUsage, isSeeded, liveMessageIdsOf, getModelInfo, isModelRegistryLoaded } from "./usage";
import { resolveModelTarget, listRoutingGroups, getRoutingGroup, createRoutingGroup, updateRoutingGroup, deleteRoutingGroup, GROUP_PREFIX, refreshGroupFromSource, upsertProfileGroup, type GroupSource, type RoutingGroup } from "./routing";
import { getSpentToday, resetModels } from "./routing-ledger";
import { getProviderCatalog, unknownModelRefs, catalogModelRefs, catalogBreakdown, checkModelRegistry, groupRefsByProvider, filterKnownModelRefs, readOpencodeConfigProviders } from "./model-catalog";
import { getProviderPresets } from "./provider-presets";
import { listSkills, listSkillRoots } from "./skills";
import { listAgentDefinitions, readAgentDefinition, isAgentName, removeGitbotAgent, writeGitbotAgent } from "./agent-defs";

/**
 * REST surface for the bot hub: bots, their threads, and a thread's messages.
 * Messages are not stored here — they are read back from the transcript of the
 * agent the thread runs on, using the thread's sdkSessionId.
 *
 * Returns true when the request was handled.
 */
export async function handleBotRoutes(
  req: IRequest,
  res: IResponse,
  workspaceCwd: string
): Promise<boolean> {
  const url = req.url ?? "/";
  const method = req.method ?? "GET";
  const path = url.split("?")[0];
  const query = parseQuery(url);

  // --- Files (composer @mentions) ---

  // GET /files/search?repoPath=&q= — fuzzy file search inside a repo, backed
  // by OpenCode's own /find/file. Paths come back repo-relative, ready to be
  // inserted as an `@mention`. Degrades to an empty list when the server
  // cannot answer, so the composer simply shows no suggestions.
  if (method === "GET" && path === "/files/search") {
    const repoPath = query.repoPath;
    const q = (query.q ?? "").trim();
    if (!repoPath) { jsonError(res, 400, "repoPath is required"); return true; }
    if (q.length < 2) { jsonOk(res, { files: [] }); return true; }
    try {
      const client = await getOpencodeClientForDir(repoPath);
      const result = await client.find.files({
        query: { directory: repoPath, query: q, dirs: "false" },
      });
      const files = (Array.isArray(result.data) ? result.data : [])
        .filter((p: unknown): p is string => typeof p === "string" && !!p && !p.startsWith("/") && !p.split(/[\\/]/).includes(".."))
        .slice(0, 20)
        .map((p: string) => ({ path: p, name: p.split("/").pop() ?? p }));
      jsonOk(res, { files });
    } catch (err: any) {
      console.warn("[files] search failed:", err?.message);
      jsonOk(res, { files: [] });
    }
    return true;
  }

  // GET /models/capabilities?model=provider/model — what the model can take.
  // Phase 2 gates the composer's clip on `image` / `pdf`; Phase 4 reads
  // `variants`. `known:false` means the provider list has not loaded (yet):
  // the UI offers the control and lets the server reject if it must.
  if (method === "GET" && path === "/models/capabilities") {
    const model = query.model ?? "";
    const slash = model.indexOf("/");
    if (slash === -1) { jsonError(res, 400, "model must be provider/model"); return true; }
    const info = getModelInfo(model.slice(0, slash), model.slice(slash + 1));
    if (!info) { jsonOk(res, { model, known: false }); return true; }
    jsonOk(res, { model, known: true, ...info });
    return true;
  }

  // GET /models/catalog?provider=magpie — the provider's own live model list.
  // opencode.json is a stale snapshot for gateways, so the routing editor must
  // not populate itself from it. `source:"unavailable"` carries a reason and
  // leaves manual entry possible.
  if (method === "GET" && path === "/models/catalog") {
    const provider = (query.provider ?? "magpie").trim() || "magpie";
    const q = (query.q ?? "").trim().toLowerCase();
    const catalog = await getProviderCatalog(provider);
    const models = catalog.models
      .filter((id) => !q || id.toLowerCase().includes(q))
      .slice(0, 500)
      .map((id) => {
        // Vision/PDF flags ride along so the picker can badge what a model
        // accepts. `image` omitted when the provider list has not loaded:
        // unknown must not read as "no vision".
        const info = getModelInfo(provider, id);
        return {
          id,
          ref: `${provider}/${id}`,
          // `known:false` means OpenCode's registry has no such model id, so a
          // turn on it dies with `Model not found` even though the gateway
          // serves it (the `commandcode` lane). The picker marks those.
          ...(isModelRegistryLoaded() ? { known: !!info } : {}),
          ...(info ? { image: info.image, pdf: info.pdf } : {}),
        };
      });
    jsonOk(res, {
      provider,
      models,
      count: models.length,
      source: catalog.source,
      ...(catalog.error ? { error: catalog.error } : {}),
    });
    return true;
  }

  // GET /models/catalog/subproviders?provider=magpie — the live catalog split
  // by gateway lane (auto/, alibabacloud/, qwen/, …) with free counts. This is
  // what the profile picker reads: "auto: 51 models (12 free)" beats a flat
  // list of 330 ids.
  if (method === "GET" && path === "/models/catalog/subproviders") {
    const provider = (query.provider ?? "magpie").trim() || "magpie";
    const breakdown = await catalogBreakdown(provider);
    jsonOk(res, breakdown);
    return true;
  }

  // GET /providers — the providers OpenCode has really loaded, for pickers
  // that need more than "magpie". The SDK shape is read loosely (array or map
  // under `all`/`providers`) and normalized to `{ id, label?, baseURL? }`.
  // apiKey / key never leave this handler. When OpenCode is not answering,
  // fall back to what opencode.json declares.
  if (method === "GET" && path === "/providers") {
    let list: any[] = [];
    // Same endpoint client.config.providers() calls. A raw fetch because the
    // SDK client only exists after initAgent(), and this route must not spawn
    // OpenCode on its own. A down server falls through to opencode.json.
    try {
      const base = process.env.GITBOT_OPENCODE_URL || "http://127.0.0.1:4096";
      const r = await fetch(`${base}/config/providers`, { signal: AbortSignal.timeout(2000) });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data: any = await r.json();
      const raw = data?.providers ?? data?.all ?? data?.data;
      list = Array.isArray(raw)
        ? raw
        : raw && typeof raw === "object"
          ? Object.entries(raw).map(([id, p]: [string, any]) => ({ id, ...p }))
          : [];
    } catch {
      list = [];
    }
    if (!list.length) {
      const cfg = readOpencodeConfigProviders();
      if (cfg) {
        list = Object.entries(cfg).map(([id, p]: [string, any]) => ({ id, ...p }));
      }
    }
    const providers: { id: string; label?: string; baseURL?: string }[] = [];
    const seen = new Set<string>();
    for (const p of list) {
      const id = typeof p?.id === "string" ? p.id.trim() : "";
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const label = typeof p?.name === "string" && p.name.trim() ? p.name.trim() : undefined;
      const opts = p?.options ?? p?.settings ?? {};
      const baseURL = typeof opts.baseURL === "string" && opts.baseURL ? opts.baseURL : undefined;
      providers.push({ id, ...(label ? { label } : {}), ...(baseURL ? { baseURL } : {}) });
    }
    jsonOk(res, { providers });
    return true;
  }

  // GET /providers/catalog — curated presets to connect a provider that is not
  // yet in opencode.json (GIT-240): models.dev top ids (1h cache, 2s timeout)
  // or the embedded offline list. `{ id, label, baseURL?, env? }`; no keys.
  if (method === "GET" && path === "/providers/catalog") {
    const providers = await getProviderPresets();
    jsonOk(res, { providers });
    return true;
  }

  // --- Routing groups ---

  // GET /routing-groups — definitions plus today's spend per model, so a
  // client can show how close each entry is to its declared budget.
  if (method === "GET" && path === "/routing-groups") {
    const groups = listRoutingGroups().map((group) => {
      // A saved group can still hold ids OpenCode never registered (written
      // before this check existed, or grandfathered through an edit). They are
      // dead entries that fan out to `Model not found`, so the list says so.
      const registry = checkModelRegistry(group.models);
      return {
        ...group,
        spentToday: Object.fromEntries(group.models.map((m) => [m, getSpentToday(m)])),
        ...(registry.unknown.length
          ? { notInOpenCode: groupRefsByProvider(registry.unknown) }
          : {}),
      };
    });
    jsonOk(res, { groups });
    return true;
  }

  // POST /routing-groups — create from the editor. Two shapes:
  //  1. Static: an explicit `models` array, checked against the provider's live
  //     catalog when it can be reached.
  //  2. Dynamic: a `source` (provider + filters); the server pulls the model
  //     list from that provider's /v1/models, so the saved ids are always valid.
  if (method === "POST" && path === "/routing-groups") {
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) { jsonError(res, 400, "name is required"); return true; }

    const src = normalizeSource(body.source);
    if (src.error) { jsonError(res, 400, src.error); return true; }

    let models: string[];
    let sourceStatus: RoutingGroup["sourceStatus"];
    if (src.source) {
      // Dynamic: the catalog decides the ids, so the catalog-unknown check
      // would only re-fetch the same list. OpenCode's registry is a different
      // set, though, and a group of ids it does not know cannot start a turn:
      // keep only what it will accept and record the rest on the group.
      const { refs, error } = await catalogModelRefs(src.source.provider, src.source);
      if (error) {
        jsonError(res, 502, `Could not read catalog for "${src.source.provider}": ${error}`);
        return true;
      }
      if (!refs.length) {
        jsonError(res, 400, `Catalog for "${src.source.provider}" returned no models after filters`);
        return true;
      }
      const known = filterKnownModelRefs(refs);
      if (!known.refs.length) {
        jsonError(
          res,
          400,
          `None of the ${refs.length} models in "${src.source.provider}" is known to OpenCode. Add them to ~/.config/opencode/opencode.json first.`,
          { notInOpenCode: groupRefsByProvider(known.unknown) },
        );
        return true;
      }
      models = known.refs;
      sourceStatus = {
        at: new Date().toISOString(),
        count: known.refs.length,
        ...(known.skipped ? { skipped: known.skipped, unknown: known.unknown } : {}),
      };
    } else {
      const parsedModels = normalizeModels(body.models);
      if (parsedModels.error) { jsonError(res, 400, parsedModels.error); return true; }
      models = parsedModels.models!;
      const unknown = await unknownModelRefs(models);
      const registry = checkModelRegistry(models);
      if (unknown.length || registry.unknown.length) {
        jsonError(res, 400, "Some models cannot be used", {
          ...(unknown.length ? { unknown } : {}),
          ...(registry.unknown.length ? { notInOpenCode: groupRefsByProvider(registry.unknown) } : {}),
        });
        return true;
      }
    }

    const parsedBudgets = normalizeBudgets(body.dailyTokenBudgets, models);
    if (parsedBudgets.error) { jsonError(res, 400, parsedBudgets.error); return true; }
    const group = createRoutingGroup({
      name,
      models,
      onError: body.onError === "fail" ? "fail" : "rotate",
      dailyTokenBudgets: parsedBudgets.budgets,
      matchers: normalizeMatchers(body.matchers),
      shortRetryMinutes: normalizeRetry(body.shortRetryMinutes),
      source: src.source,
      sourceStatus,
    });
    jsonOk(res, { group });
    return true;
  }

  // POST /routing-groups/profiles — create (or re-sync) one dynamic group per
  // sub-provider lane and cost tier, in a single call. Body:
  //   { provider?, subProviders?: string[], tiers?: ("free"|"all")[],
  //     include?, exclude?, namePrefix? }
  // Omitted `subProviders` means every lane in the live catalog. Existing
  // profiles with the same provider + lane + tier are updated, not duplicated,
  // so pressing the button twice is harmless.
  if (method === "POST" && path === "/routing-groups/profiles") {
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    const provider = typeof body.provider === "string" && body.provider.trim()
      ? body.provider.trim()
      : "magpie";
    const breakdown = await catalogBreakdown(provider);
    if (breakdown.error && !breakdown.total) {
      jsonError(res, 502, `Could not read catalog for "${provider}": ${breakdown.error}`);
      return true;
    }

    const requested = Array.isArray(body.subProviders)
      ? body.subProviders.filter((s: unknown): s is string => typeof s === "string" && !!s.trim()).map((s: string) => s.trim())
      : [];
    const lanes = requested.length
      ? requested
      : breakdown.subProviders.filter((b) => b.id !== "(root)").map((b) => b.id);
    if (!lanes.length) { jsonError(res, 400, "No sub-providers to build profiles from"); return true; }

    const rawTiers = Array.isArray(body.tiers) ? body.tiers : [];
    const tiers: ("free" | "all")[] = rawTiers.length
      ? (rawTiers.filter((t: unknown) => t === "free" || t === "all") as ("free" | "all")[])
      : ["free"];
    if (!tiers.length) { jsonError(res, 400, 'tiers must contain "free" and/or "all"'); return true; }

    const include = typeof body.include === "string" ? body.include : undefined;
    // Mock gateway placeholders (`pre-mock_*`) are not real models and were the
    // ids that broke the hand-written "all models" group. Profiles skip them by
    // default; pass `exclude: ""` to keep everything.
    const DEFAULT_PROFILE_EXCLUDE = "pre-mock";
    const exclude =
      typeof body.exclude === "string"
        ? body.exclude.trim() || undefined
        : DEFAULT_PROFILE_EXCLUDE;
    const namePrefix = typeof body.namePrefix === "string" ? body.namePrefix : undefined;

    const groups: unknown[] = [];
    const skipped: { subProvider: string; tier: string; reason: string }[] = [];
    let created = 0;
    let updated = 0;
    for (const lane of lanes) {
      for (const tier of tiers) {
        const result = await upsertProfileGroup({
          provider,
          subProvider: lane,
          freeOnly: tier === "free",
          include,
          exclude,
          namePrefix,
        });
        if (result.group) {
          groups.push(result.group);
          if (result.created) created += 1;
          else updated += 1;
        } else {
          skipped.push({
            subProvider: lane,
            tier,
            reason: result.error ? `catalog: ${result.error}` : result.reason ?? "skipped",
          });
        }
      }
    }
    jsonOk(res, { provider, groups, created, updated, skipped });
    return true;
  }

  // POST /routing-groups/:id/reset — forget the ledger for today and send
  // every thread using the group back to its first entry.
  const groupResetId = matchId(path, "/routing-groups/", "/reset");
  if (method === "POST" && groupResetId) {
    const group = getRoutingGroup(groupResetId);
    if (!group) { jsonError(res, 404, "Routing group not found"); return true; }
    resetModels(group.models);
    const ref = `${GROUP_PREFIX}${group.id}`;
    const botIds = new Set(listBots().filter((b) => b.model === ref).map((b) => b.id));
    let threads = 0;
    for (const thread of listThreads()) {
      if (botIds.has(thread.botId) && thread.routing?.groupId === group.id) {
        updateThread(thread.id, { routing: undefined });
        threads += 1;
      }
    }
    jsonOk(res, { ok: true, group: group.id, models: group.models.length, threads });
    return true;
  }

  // POST /routing-groups/:id/refresh — repopulate a dynamic group's models
  // from its provider's live catalog. Static groups return the current list
  // unchanged with a `reason: not_dynamic` note.
  const groupRefreshId = matchId(path, "/routing-groups/", "/refresh");
  if (method === "POST" && groupRefreshId) {
    const before = getRoutingGroup(groupRefreshId);
    if (!before) { jsonError(res, 404, "Routing group not found"); return true; }
    const result = await refreshGroupFromSource(groupRefreshId);
    if (result.reason === "not_found") { jsonError(res, 404, "Routing group not found"); return true; }
    if (result.reason === "not_dynamic") {
      jsonOk(res, { group: before, refreshed: false, reason: "not_dynamic" });
      return true;
    }
    if (result.error) {
      jsonError(res, 502, `Catalog refresh failed: ${result.error}`, { group: result.group });
      return true;
    }
    jsonOk(res, { group: result.group, refreshed: true, count: result.group?.models.length ?? 0 });
    return true;
  }

  const groupId = matchId(path, "/routing-groups/");
  if (groupId) {
    const group = getRoutingGroup(groupId);
    if (!group) { jsonError(res, 404, "Routing group not found"); return true; }

    if (method === "GET") {
      const registry = checkModelRegistry(group.models);
      jsonOk(res, {
        group: {
          ...group,
          spentToday: Object.fromEntries(group.models.map((m) => [m, getSpentToday(m)])),
          ...(registry.unknown.length
            ? { notInOpenCode: groupRefsByProvider(registry.unknown) }
            : {}),
        },
      });
      return true;
    }

    if (method === "PATCH") {
      const body = await readJsonBody(req, res);
      if (body === null) return true;
      const patch: Record<string, unknown> = {};

      if (body.name !== undefined) {
        const name = typeof body.name === "string" ? body.name.trim() : "";
        if (!name) { jsonError(res, 400, "name cannot be empty"); return true; }
        patch.name = name;
      }

      // A `source` patch re-pulls the models from the provider's catalog, so
      // the editor can switch a group between static and dynamic, or narrow a
      // dynamic group's filters. `source: null` clears it (back to static) and
      // keeps the current snapshot unless `models` is sent in the same PATCH.
      let sourceOwnsModels = false;
      if (body.source !== undefined) {
        const src = normalizeSource(body.source);
        if (src.error) { jsonError(res, 400, src.error); return true; }
        if (src.source) {
          const { refs, error } = await catalogModelRefs(src.source.provider, src.source);
          if (error) {
            jsonError(res, 502, `Could not read catalog for "${src.source.provider}": ${error}`);
            return true;
          }
          if (!refs.length) {
            jsonError(res, 400, `Catalog for "${src.source.provider}" returned no models after filters`);
            return true;
          }
          const known = filterKnownModelRefs(refs);
          if (!known.refs.length) {
            jsonError(
              res,
              400,
              `None of the ${refs.length} models in "${src.source.provider}" is known to OpenCode. Add them to ~/.config/opencode/opencode.json first.`,
            );
            return true;
          }
          patch.models = known.refs;
          patch.source = src.source;
          patch.sourceStatus = {
            at: new Date().toISOString(),
            count: known.refs.length,
            ...(known.skipped ? { skipped: known.skipped, unknown: known.unknown } : {}),
          };
          sourceOwnsModels = true;
        } else {
          // Clearing source keeps the current snapshot as a static list.
          patch.source = undefined;
        }
      }
      if (!sourceOwnsModels && body.models !== undefined) {
        let models = group.models;
        const parsed = normalizeModels(body.models);
        if (parsed.error) { jsonError(res, 400, parsed.error); return true; }
        models = parsed.models!;
        patch.models = models;
        // A model already saved in the group is grandfathered: the gateway can
        // retire or hide it from /v1/models, but that must not block editing
        // the group's budgets, order or name. Only refs being introduced are
        // checked against the live catalog.
        const added = models.filter((ref) => !group.models.includes(ref));
        const unknown = await unknownModelRefs(added);
        // The gateway catalog and OpenCode's registry are different sets; only
        // the second decides whether a turn can start, so a ref the gateway
        // serves but OpenCode never declared is rejected here rather than
        // discovered as `Model not found` on the bot's first prompt.
        const registry = checkModelRegistry(added);
        if (unknown.length || registry.unknown.length) {
          jsonError(res, 400, "Some models cannot be used", {
            ...(unknown.length ? { unknown } : {}),
            ...(registry.unknown.length ? { notInOpenCode: groupRefsByProvider(registry.unknown) } : {}),
          });
          return true;
        }
      }

      if (body.dailyTokenBudgets !== undefined) {
        const models = (patch.models as string[] | undefined) ?? group.models;
        const parsed = normalizeBudgets(body.dailyTokenBudgets, models);
        if (parsed.error) { jsonError(res, 400, parsed.error); return true; }
        patch.dailyTokenBudgets = parsed.budgets;
      }
      if (body.onError !== undefined) {
        patch.onError = body.onError === "fail" ? "fail" : "rotate";
      }
      if (body.matchers !== undefined) {
        patch.matchers = normalizeMatchers(body.matchers);
      }
      if (body.shortRetryMinutes !== undefined) {
        patch.shortRetryMinutes = normalizeRetry(body.shortRetryMinutes);
      }

      const updated = updateRoutingGroup(groupId, patch as any);
      jsonOk(res, { group: updated });
      return true;
    }

    if (method === "DELETE") {
      const ref = `${GROUP_PREFIX}${groupId}`;
      const users = listBots().filter((b) => b.model === ref);
      if (users.length) {
        jsonError(res, 409, `Routing group is used by ${users.length} bot(s)`, {
          bots: users.map((b) => ({ id: b.id, name: b.name })),
        });
        return true;
      }
      resetModels(group.models);
      for (const thread of listThreads()) {
        if (thread.routing?.groupId === groupId) updateThread(thread.id, { routing: undefined });
      }
      deleteRoutingGroup(groupId);
      jsonOk(res, { deleted: true });
      return true;
    }
  }

  // --- Skills ---

  // GET /skills?repoPath= — the skills index for one folder. Names, one-line
  // descriptions and the SKILL.md path; never the body. A bot stores ids from
  // here and the prompt prints this index, so the agent can open what it needs.
  //
  // With no repoPath it falls back to the folder the server was started in.
  // `gitbot start` runs inside a workspace, and that workspace's skills — an
  // OpenAgentic module, a repo's own `.agents` — are exactly the ones a user
  // expects to see without having to type a path. `roots` says where each list
  // came from, so the UI can show "Magpie 112 · OpenAgentic 72".
  if (method === "GET" && path === "/skills") {
    const requested = query.repoPath?.trim();
    const repoPath = requested || workspaceCwd;
    jsonOk(res, {
      skills: listSkills(repoPath),
      repoPath,
      fromWorkspace: !requested,
      roots: listSkillRoots(repoPath).filter((root) => root.exists),
    });
    return true;
  }

  // GET /agents/definitions?repoPath= — the agent definitions reachable from
  // here, ready to import: a workspace's project agents (OpenAgentic) first,
  // then the machine's OpenCode agents. The body is left out: the picker only
  // needs enough to choose. No repoPath means the folder the server runs in.
  if (method === "GET" && path === "/agents/definitions") {
    const requested = query.repoPath?.trim();
    const repoPath = requested || workspaceCwd;
    const agents = listAgentDefinitions(repoPath).map(({ instructions: body, ...rest }) => ({
      ...rest,
      instructionLines: body ? body.split(/\r?\n/).length : 0,
    }));
    jsonOk(res, { agents, repoPath, fromWorkspace: !requested });
    return true;
  }

  // --- Bots ---

  if (path === "/bots") {
    if (method === "GET") {
      jsonOk(res, { bots: listBots() });
      return true;
    }
    if (method === "POST") {
      const body = await readJsonBody(req, res);
      if (body === null) return true;
      if (typeof body.name !== "string" || !body.name.trim()) {
        jsonError(res, 400, "name is required");
        return true;
      }
      if (body.agent !== undefined && !isBotAgent(body.agent)) {
        jsonError(res, 400, `agent must be one of: ${BOT_AGENTS.join(", ")}`);
        return true;
      }
      const clean = cleanBotFields(body);
      if (clean.error) { jsonError(res, 400, clean.error); return true; }
      const bot = createBot({ ...body, ...clean.patch, name: body.name.trim() });
      // A bot that states what it needs from a machine gets its setup thread the
      // moment it lands here, whether it was made here or imported.
      const setupThread = ensureSetupThread(bot.id, workspaceCwd);
      jsonOk(res, { bot: getBot(bot.id) ?? bot, setupThread });
      return true;
    }
  }

  // GET /bots/export — bulk export for moving bots between projects (GIT-209).
  // Same portable allowlist as the single-bot share (ui/app/lib/share.ts):
  // machine-local state (repoPath, setupStatus, setupThreadId, threads) never
  // leaves. Optional `?ids=a,b` narrows to those ids.
  if (method === "GET" && path === "/bots/export") {
    const wanted = (query.ids ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const all = listPortableBots();
    const selected = wanted.length ? all.filter((b) => wanted.includes(b.id)) : all;
    jsonOk(res, { version: 1, bots: selected.map(portableBotPayload) });
    return true;
  }

  // POST /bots/import — bulk import of a `/bots/export` bundle (GIT-209).
  // Fail-closed: every payload is validated first; one bad entry rejects the
  // whole bundle with 400 and nothing is written. Idempotent by name (case-
  // insensitive), then by id: `mode: "skip"` (default) leaves existing bots
  // alone, `overwrite` patches them in place. Machine-local fields are never
  // imported.
  if (method === "POST" && path === "/bots/import") {
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    if (body.version !== 1) { jsonError(res, 400, "version must be 1"); return true; }
    if (!Array.isArray(body.bots) || !body.bots.length) {
      jsonError(res, 400, "bots must be a non-empty array");
      return true;
    }
    const mode = body.mode === "overwrite" ? "overwrite" : "skip";
    const parsed: ReturnType<typeof parseBotPayload>[] = [];
    for (let i = 0; i < body.bots.length; i += 1) {
      const p = parseBotPayload(body.bots[i]);
      if (p.error) { jsonError(res, 400, `bots[${i}]: ${p.error}`); return true; }
      parsed.push(p);
    }

    const existingByName = new Map(listBots().map((b) => [b.name.toLowerCase(), b]));
    const existingById = new Map(listBots().map((b) => [b.id, b]));
    let created = 0;
    let updated = 0;
    let skipped = 0;
    const seenNames = new Set<string>();
    for (const p of parsed) {
      const payload = p.bot!;
      const key = payload.name.toLowerCase();
      // Duplicate names inside one bundle: the first occurrence wins.
      if (seenNames.has(key)) { skipped += 1; continue; }
      seenNames.add(key);
      const existing = existingByName.get(key);
      if (!existing) {
        const bot = createBot(payload as any);
        existingByName.set(key, bot);
        existingById.set(bot.id, bot);
        created += 1;
        continue;
      }
      if (mode === "skip") { skipped += 1; continue; }
      const clean = cleanBotFields(payload);
      updateBot(existing.id, { ...(payload as Partial<Bot>), ...clean.patch });
      updated += 1;
    }
    jsonOk(res, { created, updated, skipped });
    return true;
  }

  // POST /bots/import-agent — build a bot out of an OpenCode agent definition.
  // The point is fidelity: `oa-qa` declares `write: false` / `edit: false` and
  // `temperature: 0.2`, and those survive the trip. Re-importing the same agent
  // updates the bot it made the first time instead of creating a twin.
  if (method === "POST" && path === "/bots/import-agent") {
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name) { jsonError(res, 400, "name is required"); return true; }
    if (!isAgentName(name)) { jsonError(res, 400, `Not an agent name: ${name}`); return true; }
    // A project agent (OpenAgentic) is not global: it is found through the
    // workspace, which is the folder the server was started in unless told
    // otherwise.
    const repoPath = typeof body.repoPath === "string" && body.repoPath.trim()
      ? body.repoPath.trim()
      : workspaceCwd;
    const def = readAgentDefinition(name, repoPath);
    if (!def) {
      jsonError(res, 404, `No agent definition named "${name}" in ${repoPath} or ~/.config/opencode/agent`, {
        available: listAgentDefinitions(repoPath).map((a) => a.name),
      });
      return true;
    }
    if (!def.instructions.trim()) {
      jsonError(res, 400, `${name}.md has no instructions below its frontmatter`);
      return true;
    }

    const bots = listBots();
    const existing =
      bots.find((b) => b.agentSource === name) ??
      bots.find((b) => b.name.toLowerCase() === name.toLowerCase());

    // The model an agent declares is a Magpie lane id; a bot that already
    // routes through a group keeps its group. Only a new bot takes the model.
    const patch: Partial<Bot> = {
      description: def.description || existing?.description || "",
      instructions: def.instructions,
      temperature: def.temperature,
      tools: def.tools,
      // A Claude-style definition lists the tools the agent may use; that is an
      // allow-list here, and it is left alone when the definition has none.
      ...(def.allowedTools ? { allowedTools: def.allowedTools } : {}),
      agentSource: name,
      ...(existing
        ? {}
        : {
            name,
            agent: isBotAgent(body.agent) ? body.agent : "opencode",
            ...(def.model ? { model: def.model } : {}),
          }),
    };

    const bot = existing ? updateBot(existing.id, patch) : createBot({ ...patch, name });
    if (!bot) { jsonError(res, 500, "Could not save the imported bot"); return true; }
    if (typeof bot.temperature === "number") {
      writeGitbotAgent(bot.id, { label: bot.name, temperature: bot.temperature, tools: bot.tools });
    }
    const setupThread = ensureSetupThread(bot.id, workspaceCwd);
    jsonOk(res, {
      bot: getBot(bot.id) ?? bot,
      setupThread,
      imported: {
        name,
        created: !existing,
        description: def.description,
        temperature: def.temperature,
        tools: def.tools,
        allowedTools: def.allowedTools,
        model: def.model,
        path: def.path,
        source: def.source,
      },
    });
    return true;
  }

  // POST /bots/:id/setup — the manual controls beside the automatic run.
  const setupBotId = matchId(path, "/bots/", "/setup");
  if (setupBotId && method === "POST") {
    const bot = getBot(setupBotId);
    if (!bot) { jsonError(res, 404, "Bot not found"); return true; }
    if (!bot.setupInstructions?.trim()) { jsonError(res, 400, "This bot has no setup instructions"); return true; }
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    const action = body.action;
    if (action !== "complete" && action !== "reset" && action !== "fail") {
      jsonError(res, 400, "action must be complete, reset or fail");
      return true;
    }
    // A reset re-arms the run and makes sure there is a thread to run it in —
    // the old one may have been deleted.
    const updated = setSetupStatus(bot.id, action === "complete" ? "complete" : action === "fail" ? "failed" : "pending");
    const setupThread = action === "reset" ? ensureSetupThread(bot.id, workspaceCwd) : undefined;
    jsonOk(res, { bot: getBot(bot.id) ?? updated, setupThread });
    return true;
  }

  const botId = matchId(path, "/bots/");
  if (botId) {
    if (method === "GET") {
      const bot = getBot(botId);
      if (!bot) { jsonError(res, 404, "Bot not found"); return true; }
      jsonOk(res, { bot });
      return true;
    }
    if (method === "PATCH") {
      const body = await readJsonBody(req, res);
      if (body === null) return true;
      if (body.agent !== undefined && !isBotAgent(body.agent)) {
        jsonError(res, 400, `agent must be one of: ${BOT_AGENTS.join(", ")}`);
        return true;
      }
      const clean = cleanBotFields(body);
      if (clean.error) { jsonError(res, 400, clean.error); return true; }
      const bot = updateBot(botId, { ...(body as Partial<Bot>), ...clean.patch });
      if (!bot) { jsonError(res, 404, "Bot not found"); return true; }
      // The agent file follows the temperature: written when there is one, gone
      // when there is not. Written here so it is ready before the next OpenCode start.
      if (typeof bot.temperature === "number") {
        writeGitbotAgent(bot.id, { label: bot.name, temperature: bot.temperature, tools: bot.tools });
      } else {
        removeGitbotAgent(bot.id);
      }
      // Setup instructions can arrive on an edit, not just at creation.
      const setupThread = ensureSetupThread(bot.id, workspaceCwd);
      jsonOk(res, { bot: getBot(bot.id) ?? bot, setupThread });
      return true;
    }
    if (method === "DELETE") {
      if (!deleteBot(botId)) { jsonError(res, 404, "Bot not found"); return true; }
      // The agent file is the bot's temperature; it goes with the bot.
      removeGitbotAgent(botId);
      jsonOk(res, { deleted: true });
      return true;
    }
  }

  // --- Threads ---

  if (path === "/threads") {
    if (method === "GET") {
      jsonOk(res, { threads: listThreads(query.botId) });
      return true;
    }
    if (method === "POST") {
      const body = await readJsonBody(req, res);
      if (body === null) return true;
      const bot = body.botId ? getBot(body.botId) : undefined;
      if (!bot) { jsonError(res, 400, "a valid botId is required"); return true; }
      // A thread runs where it is told to: the folder the user picked, else the
      // bot's default, else the directory the CLI was started in.
      const repoPath = body.repoPath ?? bot.repoPath ?? workspaceCwd;
      if (!existsSync(repoPath) || !statSync(repoPath).isDirectory()) {
        jsonError(res, 400, `Not a directory: ${repoPath}`);
        return true;
      }
      if (body.agent !== undefined && !isBotAgent(body.agent)) {
        jsonError(res, 400, `agent must be one of: ${BOT_AGENTS.join(", ")}`);
        return true;
      }
      // Setup comes first: a bot that has not prepared this machine cannot be
      // given work yet. Its own setup thread is made by the server, never here.
      if (botNeedsSetup(bot)) {
        const setupThread = ensureSetupThread(bot.id, workspaceCwd);
        jsonError(res, 409, `${bot.name} still needs to set up this machine`, {
          setupRequired: true,
          setupThreadId: setupThread?.id,
        });
        return true;
      }
      jsonOk(res, { thread: createThread(bot.id, repoPath, body.title, "chat", body.agent) });
      return true;
    }
  }

  // /threads/:id/revert stages an OpenCode rewind. The next prompt commits it;
  // unrevert cancels it. Only OpenCode exposes this, and a running turn must
  // finish (or abort) before its history can be cut.
  const revertId = matchId(path, "/threads/", "/revert");
  if (revertId && method === "POST") {
    const thread = getThread(revertId);
    if (!thread) { jsonError(res, 404, "Thread not found"); return true; }
    if (thread.agent !== "opencode" || !thread.sdkSessionId) {
      jsonError(res, 400, "Rewind is only available for OpenCode threads with history");
      return true;
    }
    if ([...sessions.values()].some(s => s.threadId === thread.id && s.status === "running")) {
      jsonError(res, 409, "Session is already running");
      return true;
    }
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    if (typeof body.messageID !== "string" || !body.messageID) {
      jsonError(res, 400, "messageID is required");
      return true;
    }
    try {
      await revertOpencodeSession(
        thread.sdkSessionId,
        body.messageID,
        thread.repoPath,
        typeof body.partID === "string" ? body.partID : undefined,
      );
      jsonOk(res, { ok: true });
    } catch (err: any) {
      jsonError(res, 500, err?.message ?? "Rewind failed");
    }
    return true;
  }

  const unrevertId = matchId(path, "/threads/", "/unrevert");
  if (unrevertId && method === "POST") {
    const thread = getThread(unrevertId);
    if (!thread) { jsonError(res, 404, "Thread not found"); return true; }
    if (thread.agent !== "opencode" || !thread.sdkSessionId) {
      jsonError(res, 400, "Rewind is only available for OpenCode threads with history");
      return true;
    }
    try {
      await unrevertOpencodeSession(thread.sdkSessionId, thread.repoPath);
      jsonOk(res, { ok: true });
    } catch (err: any) {
      jsonError(res, 500, err?.message ?? "Unrevert failed");
    }
    return true;
  }

  // /threads/:id/messages must be matched before /threads/:id
  const messagesId = matchId(path, "/threads/", "/messages");
  if (messagesId && method === "GET") {
    const thread = getThread(messagesId);
    if (!thread) { jsonError(res, 404, "Thread not found"); return true; }
    // A thread that has not had a turn yet has no transcript on disk.
    const messages = !thread.sdkSessionId
      ? []
      : thread.agent === "codex"
        ? await loadCodexTranscript(thread.sdkSessionId, thread.repoPath)
        : thread.agent === "opencode"
          ? await loadOpencodeHistory(thread.sdkSessionId, thread.repoPath)
          : await loadTranscript(thread.sdkSessionId, thread.repoPath);
    // Polling an empty array cannot tell "no turn ever ran on this thread"
    // from "a turn is running and has not spoken yet" — both answer []. An
    // orchestrator that delegates through the API reads exactly this endpoint
    // to wait for a deliverable, so the state has to be explicit.
    const active = [...sessions.values()].find((s) => s.threadId === thread.id) as any;
    const state =
      active?.status === "running"
        ? "running"
        : thread.sdkSessionId
          ? "idle"
          : "not_started";
    // An aborted OpenCode session cannot be resumed, so the thread is bound
    // to a fresh session. Show the snapshot of the dead one above it instead
    // of letting that conversation disappear from the chat (GIT-CHAT-4).
    const handoffMessages = thread.handoff?.summary
      ? [{
          id: `handoff-${thread.id}`,
          role: "assistant",
          content: [{
            type: "text",
            text: `Historial de la sesión anterior (${thread.handoff.sessionId}, abortada por el usuario):\n\n${thread.handoff.summary}`,
          }],
        }]
      : [];
    jsonOk(res, {
      messages: [...handoffMessages, ...messages],
      state,
      ...(state === "running" && active?.turnStartedAt ? { turnStartedAt: active.turnStartedAt } : {}),
      ...(state === "running" && active?.pendingPermissions?.size
        ? { pendingPermissions: active.pendingPermissions.size }
        : {}),
      ...(state === "not_started"
        ? { howToStart: `POST /chat { threadId: "${thread.id}", prompt }` }
        : {}),
    });
    return true;
  }

  // /threads/:id/usage must be matched before /threads/:id
  const usageId = matchId(path, "/threads/", "/usage");
  if (usageId && method === "GET") {
    const thread = getThread(usageId);
    if (!thread) { jsonError(res, 404, "Thread not found"); return true; }
    // Only OpenCode tracks usage; other agents return empty data
    if (thread.agent !== "opencode") {
      jsonOk(res, { usage: null });
      return true;
    }
    const threadKey = `thread:${thread.id}`;
    // Find the active session store for this thread, if a turn is running.
    const activeStore = [...sessions.values()].find(s => s.threadId === thread.id);
    const liveGitbotId = activeStore?.gitbotId;
    // Seed the historical total once per process, from OpenCode itself.
    // Mid-turn, messages the live layer already counted are excluded, so
    // seeded + live never doubles up.
    if (thread.sdkSessionId && !isSeeded(threadKey)) {
      await loadHistoricalUsage(
        await getOpencodeClientForDir(thread.repoPath),
        thread.sdkSessionId,
        threadKey,
        liveGitbotId ? liveMessageIdsOf(liveGitbotId) : undefined,
      );
    }
    let providerID: string | undefined;
    let modelID: string | undefined;
    // The model rides on the bot, not on the thread. A routing group resolves
    // to its active entry for the report.
    const model = getBot(thread.botId)?.model;
    if (model) {
      try {
        const target = resolveModelTarget(model, thread.routing?.index ?? 0);
        if (target) {
          providerID = target.providerID;
          modelID = target.modelID;
        }
      } catch {
        // A dangling group reference must not break the usage endpoint.
      }
    }
    const store = activeStore ?? { gitbotId: threadKey, model };
    const report = buildSessionReport(store, providerID, modelID, threadKey);
    jsonOk(res, { usage: report });
    return true;
  }

  const threadId = matchId(path, "/threads/");
  if (threadId) {
    if (method === "GET") {
      const thread = getThread(threadId);
      if (!thread) { jsonError(res, 404, "Thread not found"); return true; }
      jsonOk(res, { thread });
      return true;
    }
    if (method === "PATCH") {
      const body = await readJsonBody(req, res);
      if (body === null) return true;
      const thread = updateThread(threadId, body);
      if (!thread) { jsonError(res, 404, "Thread not found"); return true; }
      jsonOk(res, { thread });
      return true;
    }
    if (method === "DELETE") {
      const thread = getThread(threadId);
      if (!deleteThread(threadId)) { jsonError(res, 404, "Thread not found"); return true; }
      // Deleting the setup thread leaves the bot pointing at nothing; unbind so
      // the next run can make a fresh one.
      if (thread && thread.kind === "setup") updateBot(thread.botId, { setupThreadId: undefined });
      jsonOk(res, { deleted: true });
      return true;
    }
  }

  if (path === "/bootstrap" && method === "POST") {
    try {
      await bootstrap(workspaceCwd);
      jsonOk(res, { ok: true, bots: listBots() });
    } catch (err: any) {
      jsonError(res, 500, err?.message ?? "Bootstrap failed");
    }
    return true;
  }

  return false;
}

/** Extracts a single path segment: matchId("/bots/abc", "/bots/") -> "abc". */
function matchId(path: string, prefix: string, suffix = ""): string | null {
  if (!path.startsWith(prefix)) return null;
  let rest = path.slice(prefix.length);
  if (suffix) {
    if (!rest.endsWith(suffix)) return null;
    rest = rest.slice(0, -suffix.length);
  }
  if (!rest || rest.includes("/")) return null;
  return rest;
}

/**
 * Checks the three fields a bot gained with skills: skills, temperature and
 * tools. They are easy to get wrong from a client, and a bad one would either
 * crash a turn or quietly weaken a read-only bot, so they fail as a 400 here.
 */
function cleanBotFields(body: Record<string, unknown>): { patch: Partial<Bot>; error?: string } {
  const patch: Partial<Bot> = {};

  if (body.model !== undefined) {
    // `null` (or a blank string) is the form's "Agent default": an explicit
    // clear. It must reach the merge as an own `undefined` property, or the
    // old model survives the PATCH.
    if (body.model === null) {
      patch.model = undefined;
    } else if (typeof body.model !== "string") {
      return { patch, error: "model must be a string or null" };
    } else {
      patch.model = body.model.trim() || undefined;
    }
  }

  if (body.temperature !== undefined) {
    if (body.temperature === null) {
      patch.temperature = undefined;
    } else if (typeof body.temperature !== "number" || !Number.isFinite(body.temperature)) {
      return { patch, error: "temperature must be a number" };
    } else if (body.temperature < 0 || body.temperature > 2) {
      return { patch, error: "temperature must be between 0 and 2" };
    } else {
      patch.temperature = body.temperature;
    }
  }

  if (body.skills !== undefined) {
    if (body.skills === null) {
      patch.skills = undefined;
    } else if (!Array.isArray(body.skills) || body.skills.some((s) => typeof s !== "string")) {
      return { patch, error: "skills must be an array of skill ids" };
    } else {
      patch.skills = [...new Set(body.skills.map((s) => (s as string).trim()).filter(Boolean))];
    }
  }

  if (body.tools !== undefined) {
    if (body.tools === null) {
      patch.tools = undefined;
    } else if (typeof body.tools !== "object" || Array.isArray(body.tools)) {
      return { patch, error: "tools must be an object of tool name to boolean" };
    } else {
      const tools: Record<string, boolean> = {};
      for (const [name, on] of Object.entries(body.tools as Record<string, unknown>)) {
        if (!name.trim()) continue;
        if (typeof on !== "boolean") return { patch, error: `tools.${name} must be true or false` };
        tools[name.trim()] = on;
      }
      patch.tools = Object.keys(tools).length ? tools : undefined;
    }
  }

  return { patch };
}

function normalizeModels(input: unknown): { models?: string[]; error?: string } {
  if (!Array.isArray(input)) return { error: "models must be an array of provider/model strings" };
  const models: string[] = [];
  for (const raw of input) {
    const ref = typeof raw === "string" ? raw.trim() : "";
    const slash = ref.indexOf("/");
    if (slash <= 0 || slash === ref.length - 1) {
      return { error: `Invalid model "${ref}": expected provider/model` };
    }
    if (models.includes(ref)) return { error: `Duplicate model "${ref}"` };
    models.push(ref);
  }
  if (!models.length) return { error: "A routing group needs at least one model" };
  return { models };
}

function normalizeBudgets(
  input: unknown,
  models: string[],
): { budgets?: Record<string, number>; error?: string } {
  if (input == null) return {};
  if (typeof input !== "object" || Array.isArray(input)) {
    return { error: "dailyTokenBudgets must be an object keyed by provider/model" };
  }
  const budgets: Record<string, number> = {};
  for (const [ref, raw] of Object.entries(input as Record<string, unknown>)) {
    // A budget for a model no longer in the group is dead config, not a reason
    // to block saving. Drop it so removing a model from the group cleans its
    // budget on the next save instead of erroring — the UI may still hold the
    // stale entry after the model is removed, and leaving it would hard-fail
    // every edit.
    if (!models.includes(ref)) continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value <= 0) {
      return { error: `Budget for "${ref}" must be a positive number` };
    }
    budgets[ref] = Math.round(value);
  }
  return { budgets: Object.keys(budgets).length ? budgets : undefined };
}

function normalizeMatchers(input: unknown): Record<string, string> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const out: Record<string, string> = {};
  for (const [provider, pattern] of Object.entries(input as Record<string, unknown>)) {
    if (typeof pattern === "string" && pattern) out[provider] = pattern;
  }
  return Object.keys(out).length ? out : undefined;
}

function normalizeRetry(input: unknown): number | undefined {
  const value = Number(input);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;
}

/**
 * Coerces a `source` object from the editor/API into a GroupSource. Returns
 * `undefined` (no source, static group) when input is null/missing. A bad
 * regex string is kept as-is: the filter simply ignores patterns that fail to
 * compile, so a typo never blocks saving the group.
 */
/**
 * Portable payload for bulk export (GIT-209): the same allowlist as the
 * single-bot share code in ui/app/lib/share.ts, minus machine-local state.
 * `model` is deliberately left out: a model or routing-group ref points at
 * this machine's config, not at the bot's definition (§4), so it stays behind.
 */
const EXPORT_FIELDS = [
  "name",
  "emoji",
  "description",
  "instructions",
  "agent",
  "setupInstructions",
  "permissionMode",
  "allowedTools",
  "disallowedTools",
  "skills",
  "temperature",
  "tools",
  "agentSource",
] as const;

function portableBotPayload(bot: Bot): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of EXPORT_FIELDS) {
    const v = (bot as any)[k];
    if (v !== undefined && v !== null && v !== "") out[k] = v;
  }
  return out;
}

/**
 * Validates one import payload and returns a `NewBot`-shaped object, or an
 * error string. Accepts only portable fields; anything else is dropped.
 * Required: a non-empty `name`. Shapes match the share parser so an imported
 * bundle and a shared bot code behave the same.
 */
function parseBotPayload(input: unknown): { bot?: Record<string, any>; error?: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) return { error: "must be an object" };
  const obj = input as Record<string, unknown>;
  const name = typeof obj.name === "string" ? obj.name.trim() : "";
  if (!name) return { error: "name is required" };
  const bot: Record<string, any> = { name };
  for (const k of ["emoji", "description", "instructions", "setupInstructions", "agentSource"] as const) {
    if (obj[k] !== undefined) {
      if (typeof obj[k] !== "string") return { error: `${k} must be a string` };
      bot[k] = obj[k];
    }
  }
  if (obj.agent !== undefined) {
    if (!isBotAgent(obj.agent)) return { error: `agent must be one of: ${BOT_AGENTS.join(", ")}` };
    bot.agent = obj.agent;
  }
  if (obj.permissionMode !== undefined) {
    if (!["ask-permissions", "auto-approve", "plan"].includes(obj.permissionMode as string)) {
      return { error: "permissionMode must be ask-permissions, auto-approve or plan" };
    }
    bot.permissionMode = obj.permissionMode;
  }
  for (const k of ["allowedTools", "disallowedTools", "skills"] as const) {
    if (obj[k] !== undefined) {
      if (!Array.isArray(obj[k]) || (obj[k] as unknown[]).some((t) => typeof t !== "string")) {
        return { error: `${k} must be an array of strings` };
      }
      bot[k] = (obj[k] as string[]).map((t) => t.trim()).filter(Boolean);
    }
  }
  if (obj.temperature !== undefined) {
    if (typeof obj.temperature !== "number" || !Number.isFinite(obj.temperature) || obj.temperature < 0 || obj.temperature > 2) {
      return { error: "temperature must be a number between 0 and 2" };
    }
    bot.temperature = obj.temperature;
  }
  if (obj.tools !== undefined) {
    if (!obj.tools || typeof obj.tools !== "object" || Array.isArray(obj.tools)) {
      return { error: "tools must be an object of tool name to boolean" };
    }
    const tools: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(obj.tools as Record<string, unknown>)) {
      if (typeof v !== "boolean") return { error: `tools.${k} must be true or false` };
      tools[k] = v;
    }
    bot.tools = tools;
  }
  return { bot };
}

function normalizeSource(input: unknown): { source?: GroupSource; error?: string } {
  if (input == null) return {};
  if (typeof input !== "object" || Array.isArray(input)) {
    return { error: "source must be an object with provider, subProviders, include, exclude, onlyFree" };
  }
  const raw = input as Record<string, unknown>;
  const provider = typeof raw.provider === "string" ? raw.provider.trim() : "";
  if (!provider) return { error: "source.provider is required" };
  const source: GroupSource = { provider };
  if (Array.isArray(raw.subProviders)) {
    const lanes = raw.subProviders
      .filter((s): s is string => typeof s === "string")
      .map((s) => s.trim())
      .filter(Boolean);
    if (lanes.length) source.subProviders = [...new Set(lanes)];
  }
  if (typeof raw.include === "string" && raw.include.trim()) source.include = raw.include.trim();
  if (typeof raw.exclude === "string" && raw.exclude.trim()) source.exclude = raw.exclude.trim();
  if (raw.onlyFree !== undefined) source.onlyFree = !!raw.onlyFree;
  return { source };
}

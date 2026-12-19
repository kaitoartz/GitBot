import { execSync, spawn, type ChildProcess } from "child_process";
import { createHash } from "crypto";
import { existsSync, mkdirSync, readFileSync } from "fs";
import { homedir } from "os";
import { basename, join } from "path";
import { bindSession, dataDir, getThread, updateThread } from "./bot-store";
import {
  GROUP_PREFIX,
  classifyError,
  getRoutingGroup,
  isGroupRef,
  resolveModelTarget,
  type ModelTarget,
} from "./routing";
import { presetSystemPrompt, recordSetupOutcomeFromEvents } from "./bot-prompt";
import { writeGitbotAgent } from "./agent-defs";
import {
  emitEvent,
  scheduleCleanup,
  sessions,
  notifyPermissionsChanged,
  shouldAutoApprove,
  type SessionStore,
  type SessionSubagent,
} from "./server-common";
import {
  initContextLimits,
  parseUsageFromMessage,
  buildTurnReport,
  buildSessionReport,
  accumulateUsage,
  getModelInfo,
} from "./usage";
import { filePartFor, mentionText } from "./attachments";
import { addTokens, getSpentToday } from "./routing-ledger";
import { readUserKeys } from "./user-keys";

async function loadOpencodeSdk() {
  const sdk = await import("@opencode-ai/sdk");
  return { createOpencode: sdk.createOpencode, createOpencodeClient: sdk.createOpencodeClient };
}

// Per-directory opencode clients
const clientsByDir = new Map<string, any>();
// Reverse-lookup: opencode session ID → gitbot session ID
const sdkIdToGitbotId = new Map<string, string>();

// Cache of subagent (child) sdkSessionId → root gitbot session ID, populated by walking parentID.
const childSdkIdToRootGitbotId = new Map<string, string>();
// Dedupe concurrent in-flight parent walks for the same sdkSessionId.
const resolveInflight = new Map<string, Promise<SessionStore | undefined>>();

let sdkLoaded: any = null;

/** Bots already warned that OpenCode has not loaded their agent yet. */
const warnedPresetAgents = new Set<string>();

// Where the SDK's client looks for the server.
const OPENCODE_URL = process.env.GITBOT_OPENCODE_URL ?? "http://127.0.0.1:4096";
// The port gitbot spawns on, taken from that URL.
const OPENCODE_PORT = new URL(OPENCODE_URL).port || "4096";

// The server gitbot spawned. It is not detached, but it outlives gitbot
// whenever gitbot exits without passing on a signal, and every later start then
// finds the port taken — so gitbot stops it on the way out.
let spawnedServer: ChildProcess | null = null;

// One `opencode serve` per cloud user (GIT-217bis): each has its own port and
// XDG_DATA_HOME under <dataDir>/users/<ghId>/, so its own keys, SQLite and
// history never mix with anyone else's. Lazily spawned on first use; local
// mode never touches this map and keeps the single shared server above.
interface UserServer {
  proc: ChildProcess;
  port: number;
  url: string;
}
const userServers = new Map<string, UserServer>();
// In-flight spawns, so two concurrent turns for the same user share one process.
const userServerStarts = new Map<string, Promise<UserServer>>();
// Same per-user server port range. Above 4100 keeps clear of the shared 4096
// (and of the usual 4096-4100 tools), 1000 rows is far more than one host needs.
const USER_PORT_BASE = 4100;
const USER_PORT_SPAN = 1000;

/** Stable port for a gh id: same user, same port, across restarts. */
function userPort(ghId: string): number {
  const h = createHash("sha256").update(String(ghId)).digest();
  return USER_PORT_BASE + (h.readUInt32BE(0) % USER_PORT_SPAN);
}

function userServerDir(ghId: string): string {
  return join(dataDir(), "users", ghId, "opencode-v1-data");
}

function userServerUrl(ghId: string): string {
  return `http://127.0.0.1:${userPort(ghId)}`;
}

/** Is something answering on this URL? ("": answers without version, null: no.) */
async function serverVersionAt(base: string): Promise<string | null> {
  try {
    const res = await fetch(`${base}/config`, { signal: AbortSignal.timeout(1000) });
    if (!res.ok) return null;
  } catch {
    return null;
  }
  try {
    const res = await fetch(`${base}/global/health`, { signal: AbortSignal.timeout(1000) });
    const health = (await res.json()) as { version?: string };
    return health.version ?? "";
  } catch {
    return "";
  }
}

async function waitForServerAt(base: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await serverVersionAt(base)) !== null) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

/** Pushes the user's stored keys into THEIR opencode server (once per spawn). */
async function applyUserKeys(ghId: string, base: string): Promise<void> {
  const keys = readUserKeys(dataDir(), ghId);
  if (!keys) return;
  for (const [providerID, key] of Object.entries(keys)) {
    const r = await fetch(`${base}/auth/${encodeURIComponent(providerID)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "api", key }),
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw new Error(`OpenCode refused the ${providerID} key (HTTP ${r.status})`);
  }
}

/**
 * The user's own `opencode serve`, spawned on first use. Its own port, its own
 * data dir (SQLite + sessions + auth live there, so `opencode auth login`-style
 * keys persist in the user's folder). Reuses an already-answering server on the
 * port, like initAgent does for the shared one.
 */
async function ensureUserServer(ghId: string): Promise<UserServer> {
  const existing = userServers.get(ghId);
  if (existing) return existing;
  const inflight = userServerStarts.get(ghId);
  if (inflight) return inflight;
  const start = (async (): Promise<UserServer> => {
    const port = userPort(ghId);
    const url = userServerUrl(ghId);
    const dataHome = userServerDir(ghId);
    mkdirSync(dataHome, { recursive: true });
    if ((await serverVersionAt(url)) !== null) {
      const server: UserServer = { proc: null as unknown as ChildProcess, port, url };
      userServers.set(ghId, server);
      return server;
    }
    const bin = resolveOpencodeBin();
    if (!bin) throw new Error("No opencode 1.x binary found for the user server");
    const proc = spawn(bin.bin, ["serve", "--hostname=127.0.0.1", `--port=${port}`], {
      env: {
        ...process.env,
        XDG_DATA_HOME: dataHome,
        OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeConfigContent()),
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    let output = "";
    proc.stdout?.on("data", (chunk) => { output += String(chunk); });
    proc.stderr?.on("data", (chunk) => { output += String(chunk); });
    proc.on("exit", () => {
      if (userServers.get(ghId)?.proc === proc) userServers.delete(ghId);
    });
    if (!(await waitForServerAt(url, 15000))) {
      try { proc.kill(); } catch {}
      throw new Error(output.trim().split("\n")[0] || "opencode for user did not start in time");
    }
    const server: UserServer = { proc, port, url };
    userServers.set(ghId, server);
    return server;
  })();
  userServerStarts.set(ghId, start);
  try {
    return await start;
  } finally {
    userServerStarts.delete(ghId);
  }
}

/**
 * The client for a cloud user's turn: makes sure their server is up and holds
 * their keys, then hands back a client pointed at their baseUrl. Uses the
 * per-(user, directory) cache key so a user's clients never resolve against
 * another user's server.
 */
async function getUserClient(ghId: string, directory: string): Promise<any> {
  const server = await ensureUserServer(ghId);
  // Re-apply on every call, not only when the client is created: if this user's
  // opencode process died and was respawned, the cached client still points at
  // the same port and the fresh server has no auth. PUT /auth is idempotent and
  // local, so this also picks up a rotated key without a restart.
  await applyUserKeys(ghId, server.url);
  const key = `user:${ghId}:${directory}`;
  if (clientsByDir.has(key)) return clientsByDir.get(key);
  const { createOpencodeClient } = sdkLoaded;
  const client = createOpencodeClient({ baseUrl: server.url, directory });
  clientsByDir.set(key, client);
  try {
    const configResult = await client.config.get();
    const currentConfig = (configResult.data ?? {}) as Record<string, any>;
    await client.config.update({ body: { ...currentConfig, permission: permissionConfig } });
  } catch (err: any) {
    console.warn("  permissions: could not set permission config:", err?.message);
  }
  startEventStream(client, directory).catch((err) => {
    console.error("[gitbot] startEventStream crashed:", err);
  });
  startTurnWatchdog();
  return client;
}

const permissionConfig = {
  edit: "ask",
  bash: "ask",
  webfetch: "ask",
  doom_loop: "ask",
  external_directory: "ask",
} as const;

/**
 * What goes into OPENCODE_CONFIG_CONTENT: the permissions, plus the `mcp` map
 * from `<dataDir>/mcp.json` when it exists. That file is gitignored and holds
 * MCP credentials (headers, env), so it is read at spawn and never logged:
 * its content is passed to the child as-is, in opencode.json's `mcp` shape.
 */
function opencodeConfigContent(): Record<string, unknown> {
  const content: Record<string, unknown> = { permission: permissionConfig };
  try {
    const file = join(dataDir(), "mcp.json");
    if (existsSync(file)) {
      const parsed = JSON.parse(readFileSync(file, "utf-8"));
      // Accept either the bare map or a `{ mcp: {...} }` wrapper.
      const mcp = parsed?.mcp && typeof parsed.mcp === "object" ? parsed.mcp : parsed;
      if (mcp && typeof mcp === "object" && !Array.isArray(mcp) && Object.keys(mcp).length) {
        content.mcp = mcp;
      }
    }
  } catch {
    console.warn("[opencode] mcp.json is unreadable; starting without MCP config");
  }
  return content;
}

export async function initAgent(): Promise<boolean> {
  // The SDK is a hard dependency, so importing it proves nothing about whether
  // opencode itself is installed — and the SDK shells out to `opencode serve`.
  // Without this check the agent is offered on every machine and only fails
  // later, when a turn cannot reach a server that was never started.
  try {
    execSync("opencode --version", { stdio: "ignore" });
  } catch {
    console.warn("  opencode CLI not found — opencode agent unavailable");
    return false;
  }

  const loaded = await loadOpencodeSdk().catch(() => null) as any;

  if (!loaded?.createOpencode || !loaded?.createOpencodeClient) {
    console.warn("  @opencode-ai/sdk not found — opencode agent unavailable");
    return false;
  }

  sdkLoaded = loaded;

  // An opencode server already on the port — the user's own `opencode serve`,
  // or another gitbot's — is used as is. Spawning over it only fails with
  // "Failed to start server on port 4096" and a dump of opencode's output.
  const running = await runningServerVersion();
  if (running !== null) {
    console.log(`  opencode: using the server already running on ${OPENCODE_URL}${running ? ` (opencode ${running})` : ""}`);
    // Seed the default client and prime the context-window cache so usage
    // reports know the limits without waiting for a turn.
    const client = loaded.createOpencodeClient({ baseUrl: OPENCODE_URL });
    clientsByDir.set("", client);
    await initContextLimits(client);
    return true;
  }

  // GitBot speaks the v1 HTTP API (@opencode-ai/sdk 1.2.15). opencode 2.x
  // serves a different, password-protected /api and cannot be used here, so the
  // server is spawned from a 1.x binary we resolve ourselves instead of through
  // the SDK (which runs a bare `opencode`, unusable on Windows where it is a
  // .cmd shim, and would now pick up 2.x).
  const bin = resolveOpencodeBin();
  if (!bin) {
    console.warn(
      "  opencode: no 1.x binary found (GitBot speaks the v1 API; opencode 2.x is not compatible). " +
        "Start `opencode serve --port 4096` yourself or set GITBOT_OPENCODE_BIN to a 1.x opencode binary.",
    );
    return true;
  }

  try {
    const proc = spawn(bin.bin, ["serve", "--hostname=127.0.0.1", `--port=${OPENCODE_PORT}`], {
      env: {
        ...process.env,
        // Isolate OpenCode 1.x SQLite data from OpenCode 2.x (~/.local/share/opencode),
        // whose schema migration drops columns 1.x expects (e.g. `project_id`).
        XDG_DATA_HOME: process.env.GITBOT_OPENCODE_DATA_HOME || join(homedir(), ".gitbot", "opencode-v1-data"),
        // The SDK's own launcher passes the permission config this way.
        OPENCODE_CONFIG_CONTENT: JSON.stringify(opencodeConfigContent()),
      },
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    spawnedServer = proc;
    let output = "";
    proc.stdout?.on("data", (chunk) => { output += String(chunk); });
    proc.stderr?.on("data", (chunk) => { output += String(chunk); });
    proc.on("exit", () => { if (spawnedServer === proc) spawnedServer = null; });

    if (!(await waitForServer(15000))) {
      throw new Error(output.trim().split("\n")[0] || "did not start in time");
    }
    // Seed the default client (no directory) from the spawned server.
    clientsByDir.set("", loaded.createOpencodeClient({ baseUrl: OPENCODE_URL }));
    await initContextLimits(clientsByDir.get(""));
    console.log(`  opencode: ready (${bin.version})`);
  } catch (err: any) {
    const reason = String(err?.message ?? err).split("\n")[0];
    console.warn(`  opencode: could not start a server on ${OPENCODE_URL} (${reason}) — opencode turns will fail until one is running`);
  }

  return true;
}

/**
 * The 1.x binary to spawn. Bare `opencode` is not used directly: on Windows it
 * is a .cmd shim node cannot spawn, and its target may be 2.x.
 */
function resolveOpencodeBin(): { bin: string; version: string } | null {
  const candidates: string[] = [];
  if (process.env.GITBOT_OPENCODE_BIN) candidates.push(process.env.GITBOT_OPENCODE_BIN);
  try {
    const find = process.platform === "win32" ? "where opencode" : "which -a opencode";
    const found = execSync(find, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    for (const line of found.split(/\r?\n/)) {
      const path = line.trim();
      if (!path) continue;
      candidates.push(path);
      // Windows shims are wrappers; the real binary is quoted inside.
      if (path.toLowerCase().endsWith(".cmd")) {
        try {
          const target = readFileSync(path, "utf8").match(/"([^"]+\.exe)"/);
          if (target) candidates.push(target[1]);
        } catch {}
      }
    }
  } catch {}

  for (const bin of candidates) {
    const version = opencodeVersionOf(bin);
    // 1.x only: 2.x is a different API. "" means the binary answers without a version.
    if (version && /^v?1\./.test(version)) return { bin, version };
  }
  return null;
}

function opencodeVersionOf(bin: string): string | null {
  try {
    return execSync(`"${bin}" --version`, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return null;
  }
}

/** Resolves once the server answers its health check, false on timeout. */
async function waitForServer(timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if ((await runningServerVersion()) !== null) return true;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  return false;
}

/** Stops the opencode servers this gitbot started (shared + one per cloud user). */
export function stopAgent(): void {
  spawnedServer?.kill();
  spawnedServer = null;
  for (const [ghId, server] of userServers) {
    try { server.proc?.kill(); } catch {}
    userServers.delete(ghId);
  }
  userServerStarts.clear();
}

/**
 * The version of the opencode server answering on the port: "" when it answers
 * without saying, null when nothing answers.
 */
async function runningServerVersion(): Promise<string | null> {
  try {
    const res = await fetch(`${OPENCODE_URL}/config`, { signal: AbortSignal.timeout(1000) });
    if (!res.ok) return null;
  } catch {
    return null;
  }
  try {
    const res = await fetch(`${OPENCODE_URL}/global/health`, { signal: AbortSignal.timeout(1000) });
    const health = (await res.json()) as { version?: string };
    return health.version ?? "";
  } catch {
    return "";
  }
}

async function getClientForDir(directory: string, ghId?: string): Promise<any> {
  if (ghId) return getUserClient(ghId, directory);
  if (clientsByDir.has(directory)) return clientsByDir.get(directory);

  const { createOpencodeClient } = sdkLoaded;
  const client = createOpencodeClient({ baseUrl: OPENCODE_URL, directory });
  clientsByDir.set(directory, client);

  try {
    const configResult = await client.config.get();
    const currentConfig = (configResult.data ?? {}) as Record<string, any>;
    await client.config.update({
      body: { ...currentConfig, permission: permissionConfig },
    });
  } catch (err: any) {
    console.warn("  permissions: could not set permission config:", err?.message);
  }

  // Initialize context limits cache on the first client (directory="")
  if (directory === "") {
    initContextLimits(client).catch((err) => {
      console.warn("[usage] failed to initialize context limits:", err?.message);
    });
  }

  startEventStream(client, directory).catch((err) => {
    console.error("[gitbot] startEventStream crashed:", err);
  });
  startTurnWatchdog();
  return client;
}

export async function runAgent(store: SessionStore): Promise<void> {
  const lastUserEvent = [...store.events].reverse().find(e => e.type === "user_prompt");
  const prompt = (lastUserEvent?.prompt as string) ?? "";
  // Bytes live on the store (never in the SSE event). The legacy `{ url }`
  // shape is still honoured for callers that post attachments directly; the
  // new metadata-only event shape has no `url` and must not become a part.
  const pending = store.pendingAttachments ?? [];
  const legacyAttachments = ((lastUserEvent?.attachments as Array<{ url?: string }> | undefined) ?? [])
    .filter((a) => typeof a?.url === "string" && a.url);
  const mentions = mentionText(pending);
  // Consume the bytes now: they are either attached to this turn or dropped by
  // a failure below. A long-lived session map must not retain megabytes.
  store.pendingAttachments = undefined;
  // Reconciliation (`/sessions/:id/status`) refuses to settle a turn that is
  // still ramping up; this is the clock it reads.
  store.turnStartedAt = Date.now();
  (store as any)._msgRoles = new Map<string, string>();
  store.lastTaskToolUseId = undefined;
  store.turnHadOutput = false;
  store.turnRequest = undefined;
  store.failoverInFlight = false;
  store.ledgerTotals = new Map();
  // A new turn starts clean: last turn's retry streak and the window that
  // ignored its abort must not leak into this one.
  store.retry = undefined;
  store.recoverUntil = undefined;
  store.handledErrorMsgIds = new Set();

  try {
    // Inside the try: reaching the opencode server is the first thing that can
    // fail, and a throw here used to escape runAgent entirely, leaving the
    // session pinned to "running" — 409 on every later message, stream never closed.
    // Cloud mode: a per-user opencode server, with that user's own keys applied
    // once at spawn (getUserClient). Local mode keeps the shared one.
    const client = await getClientForDir(store.repoPath, store.cloudUser);

    if (!store.sdkSessionId) {
      const repoName = basename(store.repoPath);
      const firstLine = prompt || mentionText(pending);
      const sessionResult = await client.session.create({
        body: { title: `[${repoName}] ${firstLine.slice(0, 60) || (pending.length || legacyAttachments.length ? "Attachment message" : "New chat")}` },
        query: { directory: store.repoPath },
      });
      const sdkId = (sessionResult.data as any)?.id as string | undefined;
      if (!sdkId) {
        const detail = (sessionResult as any)?.error
          ? JSON.stringify((sessionResult as any).error)
          : "OpenCode server returned no session data (check that OpenCode 1.x is running on port 4096)";
        throw new Error(`Failed to create OpenCode session: ${detail}`);
      }
      store.sdkSessionId = sdkId;
      // Bind the hub thread to its conversation, so its next turn resumes it.
      if (store.threadId) bindSession(store.threadId, sdkId);
      emitEvent(store, "system", { subtype: "init", session_id: sdkId });
    }
    // Always register the mapping so event stream can find the store
    sdkIdToGitbotId.set(store.sdkSessionId!, store.gitbotId);


    // Resolve the bot's model: a plain "provider/model", or a routing group
    // (`group:<id>`). A group resumes at the entry its thread last used, so a
    // model that spent its quota stays skipped until the ledger resets it.
    const startIndex = groupStartIndex(store);
    let target = resolveModelTarget(store.model, startIndex);
    if (!isGroupRef(store.model)) {
      store.routing = undefined;
    }
    target = skipSpentModels(store, target);
    let modelParam = target ? { providerID: target.providerID, modelID: target.modelID } : undefined;
    let modelLabel = target?.model;
    store.activeModel = target?.model;
    if (target?.kind === "group") store.routing = { groupId: target.group.id, index: target.index };

    const system = presetSystemPrompt(store.botPreset);
    // A bot's disallowed tools are switched off for the message. Bots name
    // tools the Claude Code way ("Bash"); OpenCode's ids are lowercase.
    const tools = await presetTools(client, store);
    // Temperature is an agent-level setting in OpenCode, not a per-prompt one,
    // so a bot that carries one runs as its own registered agent.
    const agent = await presetAgent(client, store);

    // Gate binaries on what the model actually declares. Unknown capabilities
    // (older providers, no cache) degrade to "try it" rather than blocking.
    // A group skips entries that cannot take them instead of dying on the
    // first one; only a direct model with no compatible entry fails here.
    const binary = pending.filter((a) => a.kind === "image");
    if (binary.length && modelParam) {
      const images = binary.filter((a) => a.mime.startsWith("image/"));
      const pdfs = binary.filter((a) => a.mime === "application/pdf");
      const need = { images: images.length > 0, pdfs: pdfs.length > 0 };
      target = skipIncompatibleModels(store, target, need);
      // The skip may have moved the group: re-derive what the turn will send.
      modelParam = target ? { providerID: target.providerID, modelID: target.modelID } : undefined;
      modelLabel = target?.model;
      store.activeModel = target?.model;
      if (target?.kind === "group") store.routing = { groupId: target.group.id, index: target.index };
    }
    const fileParts = await Promise.all(binary.map(filePartFor));

    // Kept on the store: if OpenCode reports the quota error over the event
    // stream instead of on the prompt call, the turn is re-sent from here.
    store.turnRequest = {
      parts: [
        ...(prompt || mentions ? [{ type: "text" as const, text: [prompt, mentions].filter(Boolean).join("\n\n") }] : []),
        ...fileParts,
        ...legacyAttachments.map(att => ({ type: "file" as const, mime: "image/jpeg", url: att.url })),
      ],
      variant: store.variant,
      mode: store.mode,
      system,
      tools,
      agent,
    };

    // promptAsync returns immediately; completion signaled via event stream.
    const sent = await sendTurnPrompt(store, client, target, store.turnRequest);
    if (!sent.ok) {
      console.error("[query] promptAsync error:", sent.message);
      emitEvent(store, "agent_error", { message: sent.message });
      // The turn never started, so no idle event will follow: close the stream.
      emitEvent(store, "error", { message: sent.message });
      store.status = "error";
      store.turnRequest = undefined;
      notifyPermissionsChanged();
      scheduleCleanup(store);
      return;
    }
    // completion signaled via event stream (session.idle or session.status idle)
  } catch (err: any) {
    console.error("[query] error:", err.message);
    emitEvent(store, "agent_error", { message: err?.message ?? "Unknown error" });
    // The turn never started, so no idle event will follow: close the stream.
    emitEvent(store, "error", { message: err?.message ?? "Unknown error" });
    store.status = "error";
    store.turnRequest = undefined;
    notifyPermissionsChanged();
    scheduleCleanup(store);
  }
}

/**
 * The group entry this thread last landed on. A spent model stays skipped for
 * the next turn; the daily ledger (Phase 2) and the manual reset clear it.
 */
function groupStartIndex(store: SessionStore): number {
  if (!isGroupRef(store.model) || !store.threadId) return 0;
  const thread = getThread(store.threadId);
  const groupId = store.model!.slice(GROUP_PREFIX.length);
  if (thread?.routing?.groupId !== groupId) return 0;
  return thread.routing.index;
}

/**
 * Skips group entries whose declared daily budget is already spent, before a
 * request is sent. Models without a declared budget are never skipped: the
 * ledger only knows what the group told it. Throws when every entry is spent,
 * so the turn ends with a readable error instead of a pointless provider call.
 */
function skipSpentModels(store: SessionStore, initial: ModelTarget | undefined): ModelTarget | undefined {
  let target = initial;
  for (;;) {
    if (!target || target.kind !== "group") return target;

    // A shared lane under cooldown is out for the whole upstream account, not
    // just for the model that reported the failure. New threads start at
    // index 0, so without this check every fresh conversation burns the first
    // hop (and its retry window) re-learning the same quota answer.
    const lane = sharedLaneOf(target.model);
    if (laneIsCooling(lane)) {
      const stepped = tryFailover(
        store,
        target,
        "quota",
        "lane_cooldown",
        `${lane} is cooling down after a quota failure`,
      );
      if (stepped.target) {
        target = stepped.target;
        continue;
      }
      if (stepped.exhausted) {
        throw new Error(
          `Routing group "${target.group.name}" has no usable model right now (${lane} is out of quota)`,
        );
      }
      return target;
    }

    const budget = target.group.dailyTokenBudgets?.[target.model];
    if (!budget || budget <= 0) return target;
    const spent = getSpentToday(target.model);
    if (spent < budget) return target;

    const stepped = tryFailover(
      store,
      target,
      "daily",
      "daily_budget",
      `budget diario agotado (${spent}/${budget} tokens)`,
    );
    if (stepped.target) {
      target = stepped.target;
      continue;
    }
    if (stepped.exhausted) {
      throw new Error(`Routing group "${target.group.name}" has no budget left today`);
    }
    return target;
  }
}

/** What binaries a turn carries: images and/or PDFs. */
type Binaries = { images: boolean; pdfs: boolean };

/** Scans OpenCode `FilePartInput`s (and the legacy `{url}` shape) for binaries. */
function binariesInParts(parts: any[]): Binaries {
  let images = false;
  let pdfs = false;
  for (const part of parts ?? []) {
    if (part?.type !== "file") continue;
    const mime = String(part.mime ?? "");
    if (mime.startsWith("image/")) images = true;
    else if (mime === "application/pdf") pdfs = true;
  }
  return { images, pdfs };
}

/**
 * Why this target cannot take the given binaries ("image" | "PDF"), or null
 * when it can. Unknown capabilities (provider list not loaded) also return
 * null: the request is tried rather than blocked, matching the old gate.
 */
function binariesRejection(target: ModelTarget | undefined, need: Binaries): "image" | "PDF" | null {
  if (!target || (!need.images && !need.pdfs)) return null;
  const info = getModelInfo(target.providerID, target.modelID);
  if (!info) return null;
  if (need.images && !info.image) return "image";
  if (need.pdfs && !info.pdf) return "PDF";
  return null;
}

/**
 * Skips group entries that cannot take this turn's binaries, before the
 * request is sent — the attachments are already resolved, so the turn has to
 * land on a model that accepts them. A direct model (or a group with nowhere
 * to go: onError:"fail", a single entry, exhaustion) throws a readable error
 * instead of letting the provider reject the whole call.
 */
function skipIncompatibleModels(
  store: SessionStore,
  initial: ModelTarget | undefined,
  need: Binaries,
): ModelTarget | undefined {
  let target = initial;
  for (;;) {
    const rejected = binariesRejection(target, need);
    if (!rejected) return target;
    const label = target?.model ?? "The model";
    if (!target || target.kind !== "group") {
      throw new Error(`Model ${label} does not accept ${rejected} attachments`);
    }
    const stepped = tryFailover(
      store,
      target,
      "model",
      "model",
      `does not accept ${rejected} attachments`,
    );
    if (stepped.target) {
      target = stepped.target;
      continue;
    }
    throw new Error(
      stepped.exhausted
        ? `Routing group "${target.group.name}" has no model that accepts ${rejected} attachments`
        : `Model ${label} does not accept ${rejected} attachments`,
    );
  }
}

/** The SDK wraps server errors as `{ name, data: { message, kind } }`. */
function promptErrorMessage(err: any): string {
  const raw = (
    err?.data?.message ||
    err?.message ||
    err?.detail ||
    (typeof err === "string" ? err : "Prompt failed")
  );
  return humanizeContextError(raw);
}

/**
 * Replaces a confusing provider message with an actionable one. Cloudflare
 * Workers AI reports context overflow with numbers that speak for themselves
 * ("estimated ... tokens (51500) exceeded this model context window limit
 * (32768)") but some wrappers append "this is a request-body byte limit",
 * which sends the user to compact the wrong thing. When the message carries a
 * context-window overrun, the hint is rebuilt around what actually helps:
 * a shorter history, smaller outputs, or a model with a bigger window.
 */
export function humanizeContextError(message: string): string {
  if (!/context window limit|context length|token limit exceeded|maximum context length|too many tokens|exceed(?:ed|s)? .{0,30}context/i.test(message)) {
    return message;
  }
  const numbers = message.match(/(\d[\d,._]*)\s*\)?\s*(?:exceeded|[><])[^(\d]*\(?\s*(\d[\d,._]*)/i);
  const used = numbers?.[1];
  const limit = numbers?.[2];
  const head = used && limit
    ? `El historial + la salida reservada (${used} tokens) no entran en la ventana del modelo (${limit}).`
    : "El historial + la salida reservada no entran en la ventana de contexto del modelo.";
  return `${head} Reintentar no lo arregla: compactá la conversación (o abrí una nueva con un resumen corto), bajá max_tokens, recortá tool results/imágenes — o rotá a un modelo con ventana mayor.`;
}

/** Only send the reasoning variant to models that declare it. */
function resolveVariant(store: SessionStore, target: ModelTarget | undefined): string | undefined {
  if (!store.variant || !target) return undefined;
  const info = getModelInfo(target.providerID, target.modelID);
  return info?.variants.includes(store.variant) ? store.variant : undefined;
}

/**
 * Lanes del gateway que comparten una sola cuenta upstream. Verificado contra
 * Magpie: la lane `antigravity` es un único pool de Gemini Code Assist, así que
 * cuando una entrada se queda sin cuota (o el upstream contesta "overloaded")
 * las demás también están fuera durante un rato. Rotar por las cinco gasta
 * cinco llamadas y medio minuto para aprender lo mismo.
 *
 * Otras lanes (antseed, nvidia, openrouter, auto…) no se listan a propósito:
 * ahí cada modelo tiene su propia cuota y saltarse los sanos sería un error.
 */
const SHARED_LANES = new Set(["antigravity"]);
/** Cuánto tiempo se da por fuera a una lane compartida tras un fallo de cuota. */
const LANE_COOLDOWN_MS = 10 * 60_000;
/** lane → epoch ms hasta el que no vale la pena intentarla. */
const laneCooldown = new Map<string, number>();

/** The shared lane of a "provider/lane/model" ref, when that lane is shared. */
function sharedLaneOf(modelRef: string | undefined): string | undefined {
  if (!modelRef) return undefined;
  const parts = modelRef.split("/");
  if (parts.length < 3) return undefined;
  return SHARED_LANES.has(parts[1]) ? parts[1] : undefined;
}

function laneIsCooling(lane: string | undefined): boolean {
  if (!lane) return false;
  return (laneCooldown.get(lane) ?? 0) > Date.now();
}

/**
 * Moves a routing group one entry down. Returns the new target, an `exhausted`
 * marker when there is nowhere left to go, or nothing when this error is not
 * one another model can fix (auth, malformed request, a direct model, a group
 * explicitly told not to rotate).
 */
function tryFailover(
  store: SessionStore,
  target: ModelTarget | undefined,
  kind: ReturnType<typeof classifyError>,
  reason: string,
  detail = "",
): { target?: ModelTarget; exhausted?: boolean } {
  if (!target || target.kind !== "group") return {};
  if (kind !== "quota" && kind !== "daily" && kind !== "provider" && kind !== "model") return {};
  const group = target.group;
  if (group.onError === "fail" || group.models.length <= 1) return {};

  // A quota/overload failure on a shared lane takes the whole lane out: mark
  // it before stepping so the loop below can skip its siblings too.
  if (kind === "quota" || kind === "daily" || kind === "provider") {
    const lane = sharedLaneOf(target.model);
    if (lane) laneCooldown.set(lane, Date.now() + LANE_COOLDOWN_MS);
  }

  let nextIndex = target.index + 1;
  const skipped: string[] = [];
  while (nextIndex < group.models.length && laneIsCooling(sharedLaneOf(group.models[nextIndex]))) {
    skipped.push(group.models[nextIndex]);
    nextIndex++;
  }
  if (nextIndex >= group.models.length) {
    emitEvent(store, "agent_failover_exhausted", {
      group: group.id,
      name: group.name,
      reason,
      detail,
      ...(skipped.length ? { skipped } : {}),
      attempts: group.models.slice(0, target.index + 1).map((model) => ({
        model,
        reason: model === target.model ? reason : "unavailable",
      })),
    });
    return { exhausted: true };
  }

  const next = resolveModelTarget(store.model, nextIndex);
  if (!next) return {};
  store.routing = { groupId: group.id, index: nextIndex };
  store.activeModel = next.model;
  if (store.threadId) {
    updateThread(store.threadId, { routing: { groupId: group.id, index: nextIndex } });
  }
  emitEvent(store, "agent_failover", {
    group: group.id,
    from: target.model,
    to: next.model,
    reason,
    detail,
    index: nextIndex,
    total: group.models.length,
    ...(skipped.length ? { skipped } : {}),
  });
  console.log(
    `[routing] ${group.id}: ${target.model} -> ${next.model} (${reason}: ${detail})` +
      (skipped.length ? ` [skipeadas: ${skipped.join(", ")}]` : ""),
  );
  return { target: next };
}

/**
 * Test hook: pretend the provider answered 429 without spending quota.
 * `GITBOT_ROUTING_FORCE_FAIL=first` fails the group's first entry;
 * `GITBOT_ROUTING_FORCE_FAIL=provider/model,...` fails those exact entries.
 */
function forcedFailure(target: ModelTarget | undefined): string | undefined {
  const spec = process.env.GITBOT_ROUTING_FORCE_FAIL?.trim();
  if (!spec || !target || target.kind !== "group") return undefined;
  const matches =
    spec === "first"
      ? target.index === 0
      : spec.split(",").map((s) => s.trim()).filter(Boolean).includes(target.model);
  return matches ? `Forced failover (GITBOT_ROUTING_FORCE_FAIL): ${target.model}` : undefined;
}

/**
 * Sends one turn, rotating down the group while the provider says the current
 * model is out. Each retry replaces the failed prompt, so a 429 that never
 * started the turn cannot double-charge or duplicate the user message.
 */
async function sendTurnPrompt(
  store: SessionStore,
  client: any,
  initial: ModelTarget | undefined,
  request: NonNullable<SessionStore["turnRequest"]>,
): Promise<{ ok: true } | { ok: false; message: string }> {
  let target = initial;
  let lastMessage = "Prompt failed";

  for (;;) {
    // A rotation can land on a model that cannot take the binaries this
    // request already carries (images resolved at turn start). Re-check on
    // every hop: sending anyway makes the provider reject the whole call and
    // the group burns an entry for a failure it could have skipped.
    const rejected = binariesRejection(target, binariesInParts(request.parts));
    if (rejected) {
      const stepped = tryFailover(
        store,
        target,
        "model",
        "model",
        `does not accept ${rejected} attachments`,
      );
      if (stepped.target) {
        target = stepped.target;
        continue;
      }
      return {
        ok: false,
        message:
          stepped.exhausted && target?.kind === "group"
            ? `Routing group "${target.group.name}" has no model that accepts ${rejected} attachments`
            : `Model ${target?.model ?? store.activeModel ?? "The model"} does not accept ${rejected} attachments`,
      };
    }
    const variant = resolveVariant(store, target);
    const forced = forcedFailure(target);
    const result = forced
      ? { error: { status: 429, message: forced } }
      : await client.session.promptAsync({
          path: { id: store.sdkSessionId! },
          body: {
            parts: request.parts,
            ...(target ? { model: { providerID: target.providerID, modelID: target.modelID } } : {}),
            ...(variant ? { variant } : {}),
            // A bot's own agent (when it carries a temperature) replaces the
            // plain build agent; plan mode still wins, and is never replaced.
            ...((request.agent ?? request.mode) ? { agent: request.agent ?? request.mode } : {}),
            // A bot is a preset: its instructions ride along as the system prompt.
            // OpenCode takes it per message, so it is sent on every turn.
            ...(request.system ? { system: request.system } : {}),
            ...(request.tools ? { tools: request.tools } : {}),
          },
        });
    if (!result.error) return { ok: true };

    lastMessage = promptErrorMessage(result.error);
    const kind = classifyError(result.error, target?.providerID, target?.group);
    const stepped = tryFailover(store, target, kind, kind, lastMessage);
    if (stepped.target) {
      target = stepped.target;
      // The attempt that just failed may still emit its own idle. Left
      // unguarded it closes the turn the replacement is about to open, and the
      // user gets an empty reply instead of the next model's answer.
      store.recoverUntil = Date.now() + RECOVER_WINDOW_MS;
      continue;
    }
    if (stepped.exhausted && target?.kind === "group") {
      return {
        ok: false,
        message: `${lastMessage} — routing group "${target.group.name}" exhausted`,
      };
    }
    return { ok: false, message: lastMessage };
  }
}

/**
 * A quota error can also arrive over the event stream after the prompt was
 * accepted. Re-prompting is only safe when the assistant has not written
 * anything yet: otherwise the user message would appear twice in the thread.
 * Returns true when the turn was handed to the next model.
 */
async function failoverFromStreamError(store: SessionStore, err: any): Promise<boolean> {
  if (store.status !== "running" || store.turnHadOutput || !store.turnRequest) return false;
  // Our own abort (retry escalation, degenerate output, stalled turn) comes
  // back as an error. Rotating on it would skip a healthy model.
  if (store.selfAbortUntil && Date.now() < store.selfAbortUntil) return false;

  const target = resolveModelTarget(store.model, store.routing?.index ?? groupStartIndex(store));
  if (!target || target.kind !== "group") return false;

  const kind = classifyError(err, target.providerID, target.group);
  const stepped = tryFailover(store, target, kind, kind, promptErrorMessage(err));
  if (!stepped.target) return false;

  const message = promptErrorMessage(err);
  try {
    const client = await getClientForDir(store.repoPath, store.cloudUser);
    // The idle/reconcile path may have settled the turn while we connected.
    if (store.status !== "running") return true;
    // Same guard as the retry path: the failed attempt's idle is still in
    // flight and must not close the turn the replacement is about to open.
    store.recoverUntil = Date.now() + RECOVER_WINDOW_MS;
    const sent = await sendTurnPrompt(store, client, stepped.target, store.turnRequest);
    if (sent.ok) return true;
    console.error("[query] failover prompt failed:", sent.message);
    finishWithError(store, sent.message);
  } catch (e: any) {
    console.error("[query] failover crashed:", e?.message);
    finishWithError(store, e?.message ?? message);
  }
  return true;
}

/**
 * The single entry point for `session.error`. Rotates when the error is a
 * quota one and the turn has not produced output; otherwise reports it like
 * before. Async because the retry is another prompt call.
 */
async function handleSessionError(store: SessionStore, err: any): Promise<void> {
  if (store.failoverInFlight || store.status !== "running") return;
  store.failoverInFlight = true;
  try {
    if (await failoverFromStreamError(store, err)) return;
    const reason = promptErrorMessage(err);
    // Name the model and status: without them the message alone does not say
    // which hop of a routing group failed, or why it looked empty.
    const status = err?.data?.statusCode ?? err?.status ?? err?.statusCode ?? err?.data?.status;
    const message = [
      store.activeModel ? `${store.activeModel}:` : "",
      reason,
      typeof status === "number" ? `(HTTP ${status})` : "",
    ].filter(Boolean).join(" ") || "Session error";
    finishWithError(store, message);
  } finally {
    store.failoverInFlight = false;
  }
}

/**
 * Close a running turn as failed: one agent_error for the transcript, one
 * terminal error for the UI, and the bookkeeping both paths share. Never
 * called when the turn is already closed.
 */
function finishWithError(store: SessionStore, message: string): void {
  emitEvent(store, "agent_error", { message });
  // Terminal: the UI only closes and shows the error once it receives this,
  // and OpenCode will not send another one for the same failed turn.
  emitEvent(store, "error", { message });
  store.status = "error";
  store.turnRequest = undefined;
  store.retry = undefined;
  store.pendingPermissions.clear();
  notifyPermissionsChanged();
  scheduleCleanup(store);
}

/** OpenCode's own retry loop, as reported over `session.status`. */
interface OpenCodeRetryStatus {
  attempt?: number;
  message?: string;
}

/** How many retries of the *same* error before GitBot stops waiting for it. */
const RETRY_MAX_ATTEMPTS = 2;
/** How long a retry streak may last before GitBot stops waiting for it. */
const RETRY_MAX_MS = 30_000;
/** Window in which idle events belong to the abort GitBot issued, not the reply. */
const RECOVER_WINDOW_MS = 8_000;

/** The model the turn is currently on, or undefined when it cannot be resolved. */
function currentTarget(store: SessionStore): ModelTarget | undefined {
  try {
    return resolveModelTarget(store.model, store.routing?.index ?? groupStartIndex(store));
  } catch {
    return undefined;
  }
}

/**
 * Records a retry OpenCode reports for the running turn and decides whether to
 * keep waiting.
 *
 * A retry is OpenCode saying "that request failed, I will try it again". It is
 * the right answer for a rate limit and the wrong one for a route that can
 * never work — a retired client, an unknown model, a dead key. In that case
 * OpenCode retries with a backoff that reaches hours, so the turn never closes
 * and the chat spins "Thinking…" forever. GitBot therefore stops waiting when
 * the message says the route is permanently dead, or when the streak has gone
 * on too long either way.
 */
async function noteRetry(store: SessionStore, status: OpenCodeRetryStatus): Promise<void> {
  if (store.status !== "running") return;
  // An abort GitBot issued itself reports back as a retry event. It is not a
  // provider failure, so it must not escalate into a rotation.
  if (store.selfAbortUntil && Date.now() < store.selfAbortUntil) return;

  const message =
    typeof status?.message === "string" && status.message.trim()
      ? status.message.trim()
      : "The provider is retrying this request";
  const attempt = typeof status?.attempt === "number" && status.attempt > 0 ? status.attempt : 1;
  // A new message means a new failure: restart the clock, keep it for the same one.
  const since = store.retry && store.retry.message === message ? store.retry.since : Date.now();
  store.retry = { attempt, message, since };

  const target = currentTarget(store);
  const kind = classifyError({ message }, target?.providerID, target?.kind === "group" ? target.group : undefined);
  const permanent = kind === "model" || kind === "auth" || kind === "fatal";
  const shown = humanizeContextError(message);

  // Tell the client why nothing is arriving yet: a silent retry looks exactly
  // like a hung model, which is what made this hard to diagnose.
  emitEvent(store, "status", { status: "retry", attempt, message: shown });

  if (!permanent && attempt < RETRY_MAX_ATTEMPTS && Date.now() - since < RETRY_MAX_MS) return;
  await escalateRetry(store, shown, kind, target);
}

/**
 * Ends a retry that will not resolve on its own: hand the turn to the next
 * model of the group, or close it with the real reason.
 *
 * Re-prompting *while* OpenCode is retrying does not work — the new message is
 * stored and never answered, because the session is still busy with the failed
 * one (verified against 1.19.3). So the session is aborted first, and the idle
 * that abort emits is ignored for `RECOVER_WINDOW_MS` so it cannot close the
 * turn before the replacement prompt runs.
 */
async function escalateRetry(
  store: SessionStore,
  message: string,
  kind: ReturnType<typeof classifyError>,
  target: ModelTarget | undefined,
): Promise<void> {
  if (store.failoverInFlight || store.status !== "running") return;
  store.failoverInFlight = true;
  try {
    const label = target?.model ?? store.activeModel ?? "The model";
    const stepped = tryFailover(store, target, kind, kind, message);
    if (!stepped.target || !store.turnRequest) {
      store.selfAbortUntil = Date.now() + RECOVER_WINDOW_MS;
      try {
        const abortClient = await getClientForDir(store.repoPath, store.cloudUser);
        if (store.sdkSessionId) {
          await abortClient.session.abort({ path: { id: store.sdkSessionId } }).catch(() => {});
        }
      } catch {}
      // "Stuck" only names the symptom; if the group rotated through its
      // entries (or was a single one) the real conclusion is the group ran
      // out — the label a lone message like this was hiding.
      if (stepped.exhausted && target?.kind === "group") {
        finishWithError(store, `Routing group "${target.group.name}" exhausted: ${clip(message, 400)}`);
      } else if (kind === "provider") {
        // Nothing to rotate to and the route is not at fault: saying "stuck"
        // would blame the model for a provider that is merely busy.
        finishWithError(store, `${label} is unavailable right now: ${clip(message, 300)} — retry in a moment or switch models.`);
      } else {
        finishWithError(store, `${label} is stuck retrying: ${clip(message, 400)}`);
      }
      return;
    }

    store.recoverUntil = Date.now() + RECOVER_WINDOW_MS;
    // The abort below comes back as an "Aborted Retry" error. That failure is
    // ours, not the model's: rotating on it would skip the model we are
    // handing the turn to.
    store.selfAbortUntil = Date.now() + RECOVER_WINDOW_MS;
    const client = await getClientForDir(store.repoPath, store.cloudUser);
    try {
      if (store.sdkSessionId) {
        await client.session.abort({ path: { id: store.sdkSessionId } }).catch(() => {});
      }
    } catch {
      // An abort that fails leaves the old request running; the prompt below is
      // then queued behind it and the turn stays running until the user stops
      // it. Nothing better to do than try, so the failure is not fatal here.
    }
    // The abort's idle may have closed the turn already.
    if (store.status !== "running") return;

    const sent = await sendTurnPrompt(store, client, stepped.target, store.turnRequest);
    if (sent.ok) {
      store.retry = undefined;
      return;
    }
    finishWithError(store, sent.message);
  } catch (err: any) {
    finishWithError(store, err?.message ?? "Could not recover from a provider retry");
  } finally {
    store.failoverInFlight = false;
  }
}

/** Keeps an error message readable inside one transcript row. */
function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length <= max ? clean : `${clean.slice(0, max - 1)}…`;
}


async function presetTools(
  client: Awaited<ReturnType<typeof getClientForDir>>,
  store: SessionStore,
): Promise<Record<string, boolean> | undefined> {
  const norm = (names?: string[]) => (names ?? []).map((n) => n.trim().toLowerCase()).filter(Boolean);
  const allowed = norm(store.botPreset?.allowedTools);
  const disallowed = norm(store.botPreset?.disallowedTools);
  // A bot imported from an agent definition brings OpenCode's own tool switches
  // (`{ write: false, edit: false }`). They are the ones that hold without the
  // model's cooperation, so they ride on the same per-message map.
  const switches = Object.entries(store.botPreset?.tools ?? {})
    .filter(([, on]) => typeof on === "boolean")
    .map(([name, on]) => [name.trim().toLowerCase(), on as boolean] as const)
    .filter(([name]) => name);
  if (!allowed.length && !disallowed.length && !switches.length) return undefined;

  const tools: Record<string, boolean> = {};
  if (allowed.length) {
    const result = await client.tool.ids({ query: { directory: store.repoPath } });
    const ids = result.data;
    if (!Array.isArray(ids) || !ids.length) {
      throw new Error("Could not read OpenCode's tool list, so this bot's allowed tools cannot be enforced");
    }
    for (const id of ids) tools[id] = allowed.includes(id.toLowerCase());
  }
  for (const [name, on] of switches) tools[name] = on;
  // An explicit disallow is the last word, whichever list it came from.
  for (const name of disallowed) tools[name] = false;
  return tools;
}

/**
 * The agent name a bot with a temperature runs as. OpenCode takes temperature
 * from an agent definition, not from a prompt, and it only reads definitions
 * when it starts — a name added through its config API is accepted and then
 * rejected as unknown. So the definition is written to the agent folder and the
 * name is used only once the server actually lists it: a turn without the exact
 * temperature beats a turn that fails on an unknown agent.
 */
async function presetAgent(
  client: Awaited<ReturnType<typeof getClientForDir>>,
  store: SessionStore,
): Promise<string | undefined> {
  const preset = store.botPreset;
  const temperature = preset?.temperature;
  if (!preset || typeof temperature !== "number" || !Number.isFinite(temperature)) return undefined;
  // Plan mode runs OpenCode's own planning agent; a custom one would drop that.
  if (store.mode === "plan") return undefined;

  const name = writeGitbotAgent(preset.id, {
    label: preset.name,
    temperature,
    tools: preset.tools,
  });
  try {
    const listed = await client.app.agents({ query: { directory: store.repoPath } });
    const known = Array.isArray(listed.data) && listed.data.some((a: any) => a?.name === name);
    if (!known) {
      // Once per session: this is a standing condition, not a per-turn event.
      // Auto-restarting OpenCode here would kill other active sessions sharing
      // the server, so we warn both in server logs and over SSE (GIT-BOTS-SKILLS-5).
      const notice =
        `"${preset.name}" wants temperature ${temperature}, but OpenCode only loads agent/*.md on startup — ` +
        `this turn runs at the model default. Restart OpenCode to apply it.`;
      if (!warnedPresetAgents.has(preset.id)) {
        warnedPresetAgents.add(preset.id);
        console.warn(`[preset] ${notice}`);
        emitEvent(store, "agent_notice", {
          kind: "restart_required",
          bot: preset.name,
          agent: name,
          temperature,
          message: notice,
        });
      }
      return undefined;
    }
    return name;
  } catch (err: any) {
    console.warn(`[preset] could not check agent "${name}": ${err?.message ?? err}`);
    return undefined;
  }
}

/**
 * A client for ad-hoc SDK reads from outside the driver (usage seeding, etc.).
 * Reuses the per-directory cache; safe to call repeatedly.
 */
export async function getOpencodeClientForDir(directory: string = "", ghId?: string): Promise<any> {
  return getClientForDir(directory, ghId);
}

export async function getSessionHistory(sdkSessionId: string, directory: string = ""): Promise<{ id?: string; role: string; content: any[] }[]> {
  const client = await getClientForDir(directory);
  try {
    const messagesResult = await client.session.messages({ path: { id: sdkSessionId } });
    const allMsgs = messagesResult.data ?? [];
    const history: { id?: string; role: string; content: any[] }[] = [];
    // A failover re-prompts the same turn, and OpenCode keeps the user message
    // of every failed attempt. Collapse a run of identical consecutive user
    // messages so the thread does not show "Di hola" twice.
    let lastUserText: string | null = null;
    // Track the latest failed assistant turn (empty parts + info.error). If a
    // subsequent failover attempt succeeds, we drop it; if the turn ends with
    // no assistant output (or the user moves on to a new prompt), we surface
    // the error in history so the thread never looks silently unanswered (GIT-202).
    let pendingError: { id?: string; time?: number; message: string } | null = null;
    const flushPendingError = () => {
      if (!pendingError) return;
      history.push({
        ...(pendingError.id ? { id: pendingError.id } : {}),
        ...(pendingError.time ? { time: pendingError.time } : {}),
        role: "assistant",
        content: [{ type: "text", text: `⚠️ Error del modelo: ${pendingError.message}` }],
      });
      pendingError = null;
    };
    for (const msg of allMsgs) {
      const role = (msg as any).info?.role;
      const parts = (msg as any).parts ?? [];
      if (role === "user" || role === "assistant") {
        const blocks: any[] = [];
        for (const p of parts) {
          if (p.type === "text" && p.text) blocks.push({ type: "text", text: p.text });
          else if (p.type === "file" && p.url) {
            blocks.push({
              type: String(p.mime ?? "").startsWith("image/") ? "image_url" : "file",
              url: p.url,
              ...(p.filename ? { name: p.filename } : {}),
              ...(p.mime ? { mime: p.mime } : {}),
            });
          } else if (p.type === "tool") {
            const toolName = p.tool ?? "";
            const input = p.state?.input;
            let tool_input: string;
            try {
              tool_input = JSON.stringify(input) ?? "";
            } catch {
              tool_input = "";
            }
            const md = p.state?.metadata ?? {};
            const childSessionId = typeof md.sessionId === "string" ? md.sessionId : undefined;
            blocks.push({
              type: "tool_use",
              tool_name: toolName,
              tool_input,
              ...(p.callID ? { tool_use_id: p.callID } : {}),
              // A Task row keeps the link to its subagent so history can render
              // the card and fetch the child transcript on demand.
              ...(toolName === "task" && childSessionId
                ? {
                    subagent: {
                      childSessionId,
                      agent: p.state?.input?.subagent_type ?? null,
                      title: p.state?.title ?? p.state?.input?.description ?? null,
                      status: p.state?.status ?? null,
                    },
                  }
                : {}),
            });
          }
        }
        if (blocks.length) {
          if (role === "user") {
            const text = blocks.filter((b) => b.type === "text").map((b) => b.text).join("\n\n");
            if (text && text === lastUserText) continue;
            // A distinct new user prompt means the previous failed turn never
            // recovered: surface its error before appending the new prompt.
            flushPendingError();
            lastUserText = text;
          } else {
            // Any assistant content ends the run and supersedes any earlier
            // failed failover attempt in the same turn.
            pendingError = null;
            lastUserText = null;
          }
          const id = (msg as any).info?.id;
          // Wall-clock time of the message, for the chat's per-message stamps.
          const t = (msg as any).info?.time;
          const time = t?.updated ?? t?.created ?? undefined;
          history.push({
            ...(typeof id === "string" ? { id } : {}),
            ...(typeof time === "number" && time > 0 ? { time } : {}),
            role,
            content: blocks,
          });
        } else if (role === "assistant" && (msg as any).info?.error) {
          const info = (msg as any).info;
          const errMsg = promptErrorMessage(info.error);
          if (errMsg && !/^aborted$/i.test(errMsg.trim())) {
            const t = info.time;
            const time = t?.updated ?? t?.created ?? undefined;
            pendingError = {
              ...(typeof info.id === "string" ? { id: info.id } : {}),
              ...(typeof time === "number" && time > 0 ? { time } : {}),
              message: errMsg,
            };
          }
        }
      }
    }
    flushPendingError();
    return history;
  } catch (err: any) {
    console.error("Error loading opencode history:", err.message);
    return [];
  }
}

export async function listSessions(
  repoPath: string
): Promise<{ id: string; preview: string; updatedAt: string }[]> {
  const client = await getClientForDir(repoPath);
  try {
    const listOptions = repoPath ? { query: { directory: repoPath } } : undefined;
    const result = await client.session.list(listOptions);
    // Subagent sessions (parentID set) belong nested under their parent thread, not at chat-history top level.
    const sessionList = (result.data ?? [])
      .filter((s: any) => !s.parentID)
      .map((s: any) => ({
        id: s.id,
        preview: s.title || s.id,
        updatedAt: (() => {
          const ts = s.time?.updated || s.time?.created || 0;
          const ms = ts > 1e12 ? ts : ts * 1000;
          return new Date(ms).toISOString();
        })(),
      }));
    sessionList.sort((a: any, b: any) => b.updatedAt.localeCompare(a.updatedAt));
    return sessionList;
  } catch (err: any) {
    console.error("Error listing sessions:", err.message);
    return [];
  }
}

export async function abortSession(sdkSessionId: string, directory: string = ""): Promise<void> {
  const client = await getClientForDir(directory);
  await client.session.abort({ path: { id: sdkSessionId } });
}

/**
 * Forget OpenCode's handle after a user abort. An aborted session keeps
 * answering "Aborted Retry" to every later prompt, so the thread must not
 * resume it — the next turn has to create a fresh one (GIT-CHAT-2). Only the
 * sdk id mappings are dropped here; clearing the stored thread handle is the
 * caller's job (it owns the store).
 */
export function forgetAbortedSession(sdkSessionId: string): void {
  if (!sdkSessionId) return;
  sdkIdToGitbotId.delete(sdkSessionId);
  childSdkIdToRootGitbotId.delete(sdkSessionId);
}

/**
 * Stage a rewind: OpenCode hides the target message and everything after it,
 * and rolls file changes back when the next prompt is committed. The caller
 * must either send a prompt (commit) or unrevert (cancel).
 */
export async function revertSession(
  sdkSessionId: string,
  messageID: string,
  directory: string = "",
  partID?: string,
): Promise<void> {
  const client = await getClientForDir(directory);
  await client.session.revert({
    path: { id: sdkSessionId },
    body: { messageID, ...(partID ? { partID } : {}) },
  });
}

export async function unrevertSession(sdkSessionId: string, directory: string = ""): Promise<void> {
  const client = await getClientForDir(directory);
  await client.session.unrevert({ path: { id: sdkSessionId } });
}

export async function respondPermission(
  sdkSessionId: string,
  permissionId: string,
  approved: boolean,
  directory: string = ""
): Promise<void> {
  const client = await getClientForDir(directory);
  await client.postSessionIdPermissionsPermissionId({
    path: { id: sdkSessionId, permissionID: permissionId },
    body: { response: approved ? "once" : "reject" },
  });
}

// Extract sessionID from any event's properties
function extractSessionId(_type: string, props: any): string | undefined {
  if (props?.sessionID) return props.sessionID;
  if (props?.info?.sessionID) return props.info.sessionID;
  if (props?.part?.sessionID) return props.part.sessionID;
  return undefined;
}

function findStoreByOpencodeSdkId(sdkId: string): SessionStore | undefined {
  const gitbotId = sdkIdToGitbotId.get(sdkId) ?? childSdkIdToRootGitbotId.get(sdkId);
  if (!gitbotId) return undefined;
  return sessions.get(gitbotId);
}

/**
 * Close a running turn: usage, setup verdict, status, terminal event, cleanup.
 * Shared by the event stream (`session.idle`) and the reconciliation below so
 * both paths end a turn identically.
 */
function finalizeTurn(store: SessionStore): void {
  // A turn that already failed must not be re-closed as a success: emitting
  // `done` here would clear the error the UI is showing.
  if (store.status !== "running") return;
  // Breaking a provider retry means aborting the session, and that abort emits
  // its own idle. Closing the turn on it would report "done" for a reply that
  // was never written — and the replacement prompt is still on its way.
  if (store.recoverUntil) {
    if (Date.now() < store.recoverUntil) return;
    store.recoverUntil = undefined;
  }
  // Emit final session usage report with context window
  let providerID: string | undefined;
  let modelID: string | undefined;
  const active = store.activeModel ?? store.model;
  if (active) {
    const slashIdx = active.indexOf("/");
    if (slashIdx !== -1) {
      providerID = active.slice(0, slashIdx);
      modelID = active.slice(slashIdx + 1);
    }
  }
  const sessionReport = buildSessionReport(
    store, providerID, modelID,
    store.threadId ? `thread:${store.threadId}` : undefined,
  );
  emitEvent(store, "usage", sessionReport);
  recordSetupOutcomeFromEvents(store);
  store.status = "done";
  store.turnStartedAt = undefined;
  store.turnRequest = undefined;
  store.turnHadOutput = false;
  store.retry = undefined;
  store.pendingPermissions.clear();
  notifyPermissionsChanged();
  emitEvent(store, "done", {});
  scheduleCleanup(store);
}

/** A turn younger than this may still be starting; never reconcile it away. */
const RECONCILE_MIN_AGE_MS = 5000;

/**
 * A `busy` session that has emitted nothing for this long is hung: the provider
 * request neither completed nor failed (a stuck gateway HTTP call), so OpenCode
 * reports `busy` forever and no `session.idle` will ever arrive. Twenty silent
 * minutes is not real work for these bots — their tool timeouts are minutes —
 * so the watchdog aborts the session and settles the turn instead.
 */
export const BUSY_STALL_MS = 20 * 60_000;

/**
 * Detects the DeepSeek-style junk where the model echoes the tool-result
 * scaffold back — hundreds of empty `<result> </result>` tags instead of an
 * answer. That arrives as plain 200 text, so `classifyError` never sees it.
 * A real answer that mentions the tag once or twice stays untouched: the
 * threshold demands a pile of scaffolds with nothing else said.
 */
const DEGENERATE_SCAFFOLD = /<result>\s*<\/result>/g;
export function isDegenerateOutput(text: string): boolean {
  if (!text) return false;
  const scaffolds = text.match(DEGENERATE_SCAFFOLD)?.length ?? 0;
  if (scaffolds < 15) return false;
  const stripped = text.replace(DEGENERATE_SCAFFOLD, "").trim();
  return stripped.length < 200;
}

/** exported so the rules are unit-testable. */
export function shouldAbortStalledTurn(
  store: SessionStore,
  status: { type?: string } | undefined,
  now = Date.now(),
): boolean {
  if (store.agent !== "opencode" || store.status !== "running" || !store.sdkSessionId) return false;
  if (!status || status.type !== "busy") return false;
  // A retry is being broken: events are sparse on purpose while the replacement
  // prompt travels, so the stall clock means nothing yet.
  if (store.recoverUntil && now < store.recoverUntil) return false;
  const lastActivity = store.lastEventAt ?? store.turnStartedAt;
  if (lastActivity === undefined) return false;
  return now - lastActivity >= BUSY_STALL_MS;
}

/**
 * Bind a `task` tool part to its child session. S3 proved the part carries
 * `state.metadata.sessionId` (and `parentSessionId`), so the mapping is exact:
 * no need to guess which child belongs to which Task row, and no extra
 * `session.children` round-trip.
 */
function trackTaskSubagent(store: SessionStore, part: any): void {
  const md = part.state?.metadata ?? {};
  const childSessionId = typeof md.sessionId === "string" && md.sessionId ? md.sessionId : undefined;
  const parentToolUseId = typeof part.callID === "string" && part.callID ? part.callID : undefined;
  if (!childSessionId || !parentToolUseId) return;

  const raw = part.state?.status;
  const status: SessionSubagent["status"] =
    raw === "completed" ? "completed" : raw === "error" ? "error" : "running";

  if (!store.subagents) store.subagents = new Map();
  if (!store.childToParentTool) store.childToParentTool = new Map();
  const prev = store.subagents.get(parentToolUseId);
  const agent =
    typeof part.state?.input?.subagent_type === "string" ? part.state.input.subagent_type : prev?.agent;
  const title =
    typeof part.state?.title === "string" && part.state.title ? part.state.title : prev?.title;

  const entry: SessionSubagent = { parentToolUseId, childSessionId, agent, title, status };
  store.subagents.set(parentToolUseId, entry);
  store.childToParentTool.set(childSessionId, parentToolUseId);
  // Warm the child→root cache with the exact link, so child events route
  // immediately instead of waiting for a parentID walk.
  childSdkIdToRootGitbotId.set(childSessionId, store.gitbotId);

  if (prev && prev.status === status) return;
  emitEvent(store, "subagent", {
    phase: status === "completed" ? "finished" : status === "error" ? "error" : "started",
    ...entry,
  });
}
/** Guards for reconciliation, exported so the rules are unit-testable. */
export function shouldReconcileTurn(
  store: SessionStore,
  now = Date.now(),
  minAgeMs = RECONCILE_MIN_AGE_MS,
): boolean {
  if (store.agent !== "opencode" || store.status !== "running" || !store.sdkSessionId) return false;
  if (store.pendingPermissions.size > 0) return false;
  return !!store.turnStartedAt && now - store.turnStartedAt >= minAgeMs;
}

/**
 * Reconcile a store that still says "running" against OpenCode itself.
 *
 * `session.idle` travels over a single global event stream with no replay: if
 * that stream hiccups, the reply lands in the UI but the terminal event never
 * does, and the thread spins "Thinking…" forever. `/sessions/:id/status` calls
 * this so a poll can settle the turn; returns true when it just did.
 */
export async function reconcileTurnStatus(
  store: SessionStore,
  minAgeMs = RECONCILE_MIN_AGE_MS,
): Promise<boolean> {
  if (!shouldReconcileTurn(store, Date.now(), minAgeMs)) return false;

  const client = await getClientForDir(store.repoPath, store.cloudUser);
  const result = await client.session.status();
  // The map holds active sessions only: an absent id means the session is not
  // busy. `type` is "busy" | "retry" | "idle" on 1.19.x.
  const status = (result?.data ?? {})[store.sdkSessionId!];
  if (status && status.type === "retry") {
    // Polling is the last line of defence for a client that is not watching
    // this bot: the same retry rule as the event stream, applied on a timer.
    await noteRetry(store, status);
    return store.status !== "running";
  }
  if (status && status.type !== "idle") {
    if (!shouldAbortStalledTurn(store, status)) return false;
    // OpenCode still says "busy" but the turn has been silent far too long:
    // the provider call will never return and no idle will ever arrive. Abort
    // and settle, or the bot spins "Thinking…" until the server is restarted.
    const silentMs = Date.now() - (store.lastEventAt ?? store.turnStartedAt!);
    console.warn(`[watchdog] ${store.gitbotId}: busy ${Math.round(silentMs / 60000)}m sin eventos; abortando turno colgado`);
    store.selfAbortUntil = Date.now() + RECOVER_WINDOW_MS;
    await abortSession(store.sdkSessionId!, store.repoPath).catch(() => {});
    finalizeTurn(store);
    return true;
  }

  finalizeTurn(store);
  return true;
}

/** How often the watchdog asks OpenCode about turns GitBot still calls running. */
const WATCHDOG_MS = 15_000;
/**
 * A turn younger than this is never reconciled by the watchdog: a prompt takes
 * a moment to reach the provider, and a session that has not been marked busy
 * yet must not be mistaken for a finished one.
 */
const WATCHDOG_MIN_AGE_MS = 20_000;

let watchdogTimer: ReturnType<typeof setInterval> | null = null;

/**
 * Settles turns whose terminal event never arrived.
 *
 * The event stream is the fast path, and it is the only thing that closes a
 * turn promptly. But it is a single connection to a separate process: when it
 * dies, nothing in GitBot is triggered by the failure, so a bot left working in
 * the background would stay "Thinking…" indefinitely — the chat only reconciles
 * while it is being watched. This sweep is the floor: every running turn is
 * checked against OpenCode itself, no matter who is looking.
 */
export async function sweepRunningTurns(): Promise<number> {
  const running = [...sessions.values()].filter((store) =>
    shouldReconcileTurn(store, Date.now(), WATCHDOG_MIN_AGE_MS),
  );
  let settled = 0;
  for (const store of running) {
    try {
      if (await reconcileTurnStatus(store, WATCHDOG_MIN_AGE_MS)) settled += 1;
    } catch (err: any) {
      // A gateway blip must not kill the sweep: the next tick retries.
      console.warn(`[watchdog] could not reconcile ${store.gitbotId}: ${err?.message ?? err}`);
    }
  }
  return settled;
}

export function startTurnWatchdog(): void {
  if (watchdogTimer) return;
  watchdogTimer = setInterval(() => {
    void sweepRunningTurns();
  }, WATCHDOG_MS);
  // Never keep the process alive just for the sweep.
  watchdogTimer.unref?.();
}

// Walk session.parentID via the SDK until we land on a session we own (root) or run out.
// Returns the root gitbot store and caches the mapping. Used to route subagent events
// to the parent thread.
async function resolveParentStore(client: any, sdkSessionId: string): Promise<SessionStore | undefined> {
  const direct = findStoreByOpencodeSdkId(sdkSessionId);
  if (direct) return direct;

  const inflight = resolveInflight.get(sdkSessionId);
  if (inflight) return inflight;

  const promise = (async () => {
    let cur = sdkSessionId;
    for (let hops = 0; hops < 5; hops++) {
      const got = await client.session.get({ path: { id: cur } }).catch(() => null);
      const data = got?.data;
      if (!data?.parentID) return undefined;
      cur = data.parentID;
      const rootGitbotId = sdkIdToGitbotId.get(cur);
      if (rootGitbotId) {
        childSdkIdToRootGitbotId.set(sdkSessionId, rootGitbotId);
        return sessions.get(rootGitbotId);
      }
    }
    return undefined;
  })();
  resolveInflight.set(sdkSessionId, promise);
  promise.finally(() => resolveInflight.delete(sdkSessionId));
  return promise;
}

/** Directories with a live event subscription, so a restart cannot double it. */
const streamingDirs = new Set<string>();

/**
 * Reads OpenCode's single global event stream for one directory.
 *
 * The stream can *end* without an error — OpenCode closes it on a restart, or
 * when the connection is dropped by the OS. A `for await` that simply finishes
 * would leave GitBot blind: no `session.idle`, no `session.error`, nothing. Every
 * turn from then on would spin "Thinking…" forever with no way to notice, which
 * is exactly what happened to a bot left running in the background. So the loop
 * re-subscribes whether it ended cleanly or threw.
 */
async function startEventStream(client: any, directory: string) {
  if (streamingDirs.has(directory)) return;
  streamingDirs.add(directory);
  try {
    await consumeEventStream(client, directory);
  } finally {
    streamingDirs.delete(directory);
  }
  setTimeout(() => {
    startEventStream(client, directory).catch((err) => {
      console.error("[event-stream] restart failed:", err?.message ?? err);
    });
  }, 2000);
}

async function consumeEventStream(client: any, directory: string) {
  try {
    const events = await client.event.subscribe();
    console.log(`[event-stream] subscribed (${directory || "no dir"})`);
    for await (const event of events.stream) {
      const type = event.type as string;
      const props = event.properties as any;
      if (type.startsWith("server.")) continue;

      const sdkSessionId = extractSessionId(type, props);
      if (!sdkSessionId) continue;

      let store = findStoreByOpencodeSdkId(sdkSessionId);
      if (!store) {
        console.log(`[event-stream] resolving parent store for unknown session ${sdkSessionId} (type: ${type})`);
        void resolveParentStore(client, sdkSessionId);
        continue;
      }
      // Child events: store was reached via childSdkIdToRootGitbotId (root's parent store),
      // so its sdkSessionId differs from the event's sdkSessionId.
      const isChildEvent = sdkSessionId !== store.sdkSessionId;

      // Real link when the parent `task` part exposed its child session;
      // `lastTaskToolUseId` stays as the fallback for older parts.
      const parentToolUseId = isChildEvent
        ? store.childToParentTool?.get(sdkSessionId) ?? store.lastTaskToolUseId
        : undefined;

      // Track message roles so we can filter out user message parts
      if (type === "message.updated") {
        const info = props.info;
        if (info?.id && info?.role) {
          if (!(store as any)._msgRoles) (store as any)._msgRoles = new Map<string, string>();
          (store as any)._msgRoles.set(info.id, info.role);
        }
        // Usage for the parent and for children: a subagent's tokens count
        // toward the turn total but not toward the parent's context window.
        if (info?.role === "assistant") {
          // Some providers surface a failure as an assistant message carrying
          // `error` and no parts (e.g. a dead endpoint). Treat it like the
          // session.error event so the group can move on instead of ending
          // the turn with an invisible empty reply.
          //
          // `message.updated` fires again on every part of the same message, so
          // the same error arrives several times. Acting on each one rotated the
          // group once per update and blamed the next model for the previous
          // model's failure; one error per message is the truth.
          if (info.error && !isChildEvent) {
            if (!store.handledErrorMsgIds) store.handledErrorMsgIds = new Set();
            if (!store.handledErrorMsgIds.has(info.id)) {
              store.handledErrorMsgIds.add(info.id);
              void handleSessionError(store, info.error);
            }
          }
          const snapshot = parseUsageFromMessage(props);
          if (snapshot) {
            // Ledger only when the active group set a budget for this model;
            // otherwise every message would pay for a pointless file write.
            const ref = info.providerID && info.modelID ? `${info.providerID}/${info.modelID}` : "";
            const group = store.routing ? getRoutingGroup(store.routing.groupId) : undefined;
            if (ref && group?.dailyTokenBudgets?.[ref]) {
              const totals = store.ledgerTotals ?? (store.ledgerTotals = new Map());
              const prev = totals.get(info.id) ?? 0;
              const delta = Math.max(0, snapshot.total - prev);
              if (delta > 0) addTokens(ref, delta);
              totals.set(info.id, Math.max(prev, snapshot.total));
            }
            const report = buildTurnReport(info.id, snapshot, store.model);
            if (report) {
              accumulateUsage(store.gitbotId, snapshot, info.id, { updateWindow: !isChildEvent });
              emitEvent(store, "usage", {
                ...report,
                ...(parentToolUseId ? { parent_tool_use_id: parentToolUseId } : {}),
              });
            }
          }
        }
      }

      if (type === "message.part.updated") {
        const part = props.part;
        const msgRole = (store as any)._msgRoles?.get(part.messageID);

        if (part.type === "text") {
          const text = part.text ?? "";
          if (text && msgRole === "assistant") {
            store.turnHadOutput = true;
            // Real output means the abort that started this replacement turn is
            // long past: its idle can no longer be mistaken for the reply's.
            if (!isChildEvent) store.recoverUntil = undefined;
            emitEvent(store, "assistant", {
              content: text,
              ...(parentToolUseId ? { parent_tool_use_id: parentToolUseId } : {}),
            });
            // Degenerate output (a model echoing the tool-result scaffold back,
            // hundreds of empty `<result> </result>`) only exists as 200 text:
            // classifyError never sees it. Rotate the group for the next turn
            // and stop the junk at the source instead of feeding the context
            // another 20 minutes of scaffolds.
            if (!isChildEvent && store.sdkSessionId) {
              const anyStore = store as any;
              const texts = anyStore._msgText ?? (anyStore._msgText = new Map<string, string>());
              const acc = (texts.get(part.messageID) ?? "") + text;
              texts.set(part.messageID, acc);
              const handled = anyStore._degenHandled ?? (anyStore._degenHandled = new Set<string>());
              if (isDegenerateOutput(acc) && !handled.has(part.messageID)) {
                handled.add(part.messageID);
                texts.delete(part.messageID);
                console.warn(`[routing] ${store.gitbotId}: salida degenerada (andamiaje <result> vacio); rotando y abortando`);
                const target = resolveModelTarget(store.model, store.routing?.index ?? groupStartIndex(store));
                tryFailover(store, target, "model", "degenerate-output", "model echoed empty <result> scaffolds instead of answering");
                // The abort reports back as an "Aborted Retry" error: ours, not
                // the model's. Mark it so it cannot trigger a second rotation.
                store.selfAbortUntil = Date.now() + RECOVER_WINDOW_MS;
                void getClientForDir(store.repoPath, store.cloudUser)
                  .then((c) => c.session.abort({ path: { id: store.sdkSessionId! } }))
                  .catch(() => { /* the stream dying is the point */ });
              }
            }
          }
        }
        if (part.type === "tool") {
          const state = part.state;
          if (state?.status === "running" || state?.status === "completed") {
            const title = state.title;
            const input = state.input ?? {};
            const label = title || formatToolInput(part.tool, input);
            // A `task` part names its child session in metadata: that is the
            // real link (no guessing from "last task seen").
            if (!isChildEvent && part.tool === "task") {
              if (part.callID) store.lastTaskToolUseId = part.callID;
              trackTaskSubagent(store, part);
            }
            if (!isChildEvent) store.turnHadOutput = true;
            emitEvent(store, "tool_use", {
              tool_name: part.tool,
              tool_input: label,
              ...(part.callID ? { tool_use_id: part.callID } : {}),
              ...(parentToolUseId ? { parent_tool_use_id: parentToolUseId } : {}),
            });
          }
        }
        if (part.type === "step-start" && !isChildEvent) {
          emitEvent(store, "status", { status: "thinking" });
        }
      }

      if (type === "permission.asked") {
        const permId = props.id;
        const permType = props.permission as string || "";
        const patterns: string[] = props.patterns ?? [];

        let toolName: string;
        let input: Record<string, unknown>;
        if (permType === "bash") {
          toolName = "Bash";
          input = { command: patterns.join(" ") };
        } else if (permType === "edit") {
          toolName = "Edit";
          const filePath = props.metadata?.filepath || patterns[0] || "";
          const diff = props.metadata?.diff as string | undefined;
          let old_string = "";
          let new_string = "";
          if (diff) {
            const removed: string[] = [];
            const added: string[] = [];
            for (const line of (diff as string).split("\n")) {
              if (line.startsWith("-") && !line.startsWith("---")) removed.push(line.slice(1));
              else if (line.startsWith("+") && !line.startsWith("+++")) added.push(line.slice(1));
            }
            old_string = removed.join("\n");
            new_string = added.join("\n");
          }
          input = { file_path: filePath, old_string, new_string };
        } else if (permType === "webfetch") {
          toolName = "WebFetch";
          input = { url: patterns[0] ?? "" };
        } else {
          toolName = permType || props.title || "Unknown";
          input = patterns.length > 0 ? { patterns } : (props.metadata ?? {});
        }

        if (permId) {
          if (shouldAutoApprove(store.agent, toolName, store.permissionMode)) {
            // Respond on the child's own sdkSessionId, not the parent's.
            respondPermission(sdkSessionId, permId, true, store.repoPath).catch(() => {});
          } else {
            const parentToolUseId = isChildEvent ? store.lastTaskToolUseId : undefined;
            store.pendingPermissions.set(permId, {
              resolve: () => {},
              input,
              toolName,
              toolUseID: permId,
              askedBySdkSessionId: sdkSessionId,
            });
            notifyPermissionsChanged();
            emitEvent(store, "permission_request", {
              toolUseID: permId,
              toolName,
              input,
              ...(parentToolUseId ? { parent_tool_use_id: parentToolUseId } : {}),
            });
          }
        }
      }

      // Child-session lifecycle events do NOT terminate the parent thread —
      // the parent's own session.idle/error governs the thread's lifecycle.
      if (isChildEvent) continue;

      if (type === "session.error") {
        const err = props?.error;
        // Fire-and-forget: the retry is another prompt call, and the stream
        // must stay free to deliver later events.
        void handleSessionError(store, err);
      }

      if (type === "session.status") {
        const status = props?.status;
        if (status?.type === "retry") {
          // OpenCode is waiting to retry a request that already failed. Left
          // alone, a retry that can never succeed keeps the turn "running"
          // forever and the chat spins "Thinking…" with nothing coming.
          void noteRetry(store, status);
        } else if (status?.type === "busy") {
          // The replacement prompt of a retry recovery is running, so the turn
          // is genuinely open again and its idle must be honoured.
          store.recoverUntil = undefined;
        } else if (status?.type === "idle") {
          finalizeTurn(store);
        }
      }

      if (type === "session.idle") {
        finalizeTurn(store);
      }
    }
    console.warn(`[event-stream] stream ended (${directory || "no dir"}) — re-subscribing`);
  } catch (err: any) {
    console.error("[event-stream] error:", err?.message ?? err);
  }
}

function formatToolInput(toolName: string, input: Record<string, unknown>): string {
  const name = toolName.toLowerCase().replace(/_/g, "");
  switch (name) {
    case "bash":
      return input.command
        ? (input.description ? `${input.description}: ${input.command}` : `${input.command}`)
        : toolName;
    case "read":
    case "readfile":
      return input.file_path ? `${input.file_path}` : toolName;
    case "write":
    case "writefile": {
      if (!input.file_path) return toolName;
      const len = typeof input.content === "string" ? input.content.length : null;
      return len != null ? `${input.file_path} (${len} chars)` : `${input.file_path}`;
    }
    case "edit":
    case "editfile":
      return input.file_path ? `${input.file_path}` : toolName;
    case "glob":
      return input.pattern
        ? (input.path ? `${input.pattern} in ${input.path}` : `${input.pattern}`)
        : toolName;
    case "grep":
      return input.pattern
        ? (input.path ? `/${input.pattern}/ in ${input.path}` : `/${input.pattern}/`)
        : toolName;
    case "task":
      return input.description ? `[${input.subagent_type}] ${input.description}` : toolName;
    case "webfetch":
      return input.url ? `${input.url}` : toolName;
    case "websearch":
      return input.query ? `"${input.query}"` : toolName;
    case "notebookedit":
      return input.notebook_path ? `${input.notebook_path} (${input.edit_mode || "replace"})` : toolName;
    default: {
      const vals = Object.values(input).filter(v => typeof v === "string" && v.length < 100);
      return vals.length > 0 ? `${vals[0]}` : toolName;
    }
  }
}

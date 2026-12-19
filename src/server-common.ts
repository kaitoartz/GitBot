import { networkInterfaces } from "os";
import { join } from "path";
import { execSync, execFile, spawn } from "child_process";
import http from "node:http";
import { EventEmitter } from "events";
import qrcode from "qrcode-terminal";
import { serveUiFile, uiAvailable, uiFileFor } from "./static-ui";
import { listRepos, cloneRepo, createFolder, listDir, listAnyDir, readFile, getRepoDetails, browseDirs } from "./workspace";
import { releaseUsage } from "./usage";

// --- Transport abstractions ---
// These interfaces cover the exact surface area that route handlers use.
// http.IncomingMessage/ServerResponse satisfy them structurally.

export interface IRequest {
  method: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  on(event: "close", listener: () => void): this;
  on(event: "data", listener: (chunk: Buffer | string) => void): this;
  on(event: "end", listener: () => void): this;
  on(event: "error", listener: (err: Error) => void): this;
  on(event: string, listener: (...args: any[]) => void): this;
}

export interface IResponse {
  headersSent: boolean;
  writableEnded: boolean;
  destroyed?: boolean;
  writeHead(statusCode: number, headers?: Record<string, string | string[]>): void;
  write(chunk: string): void;
  end(chunk?: string): void;
}

const SERVER_VERSION: string = require("../package.json").version;
// Semver range of client app versions this server build can service.
// Raise the floor when a breaking protocol change makes old clients incompatible.
const CLIENT_VERSION_RANGE = ">=1.0.0";

export const PORT_RANGE_START = 32100;
export const PORT_RANGE_END = 32199;

export function findAvailablePort(startPort: number, endPort: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const tryPort = (port: number) => {
      if (port > endPort) {
        reject(new Error(`No available port found in range ${startPort}–${endPort}`));
        return;
      }
      const server = http.createServer();
      server.listen(port, () => {
        server.close(() => resolve(port));
      });
      server.on("error", () => tryPort(port + 1));
    };
    tryPort(startPort);
  });
}

// Adapters that exist on the machine but are not reachable from a phone on the
// same Wi-Fi: WSL, Hyper-V, Docker, VPNs. Picking one makes the startup QR scan
// into a dead URL, which is the classic "same network, page does not load".
const VIRTUAL_ADAPTER =
  /(vEthernet|WSL|Docker|Hyper-V|Loopback|Tailscale|ZeroTier|VMware|VirtualBox|TAP-|Hamachi|WireGuard|NordLynx|utun)/i;

/** Score a LAN address: home routers first, CG-NAT/internal last. */
function lanScore(address: string): number {
  if (/^192\.168\./.test(address)) return 5;
  if (/^10\./.test(address)) return 4;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(address)) return 3;
  if (/^169\.254\./.test(address)) return 0; // link-local: never useful
  return 1;
}

/** Every non-internal IPv4 with the most likely LAN address first. */
export function getLocalIPs(): { name: string; address: string }[] {
  const nets = networkInterfaces();
  const found: { name: string; address: string; score: number }[] = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]!) {
      if (net.family !== "IPv4" || net.internal) continue;
      if (net.address.startsWith("127.")) continue;
      found.push({
        name,
        address: net.address,
        score: lanScore(net.address) + (VIRTUAL_ADAPTER.test(name) ? -10 : 0),
      });
    }
  }
  found.sort((a, b) => b.score - a.score || a.address.localeCompare(b.address));
  return found.map(({ name, address }) => ({ name, address }));
}

export function getLocalIP(): string {
  return getLocalIPs()[0]?.address ?? "localhost";
}

export function getPublicIP(): Promise<string | null> {
  return new Promise((resolve) => {
    http.get("http://api.ipify.org", (res) => {
      let data = "";
      res.on("data", (chunk) => { data += chunk; });
      res.on("end", () => resolve(data.trim() || null));
      res.on("error", () => resolve(null));
    }).on("error", () => resolve(null));
  });
}

export function getTailscaleIP(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile("tailscale", ["status"], { timeout: 2000 }, (err) => {
      if (err) return resolve(null);
      execFile("tailscale", ["ip", "-4"], { timeout: 2000 }, (err, stdout) => {
        if (err) return resolve(null);
        const ip = stdout.trim().split("\n")[0];
        resolve(ip || null);
      });
    });
  });
}

export async function showQR(network: string, port: number): Promise<void> {
  let url: string;
  let label: string;
  let alternatives: string[] = [];

  if (network === "tailscale") {
    const tsIP = await getTailscaleIP();
    if (!tsIP) {
      console.error("  Tailscale IP not found. Is Tailscale running?");
      process.exit(1);
    }
    url = `http://${tsIP}:${port}`;
    label = "Tailscale";
  } else if (network === "remote-ip") {
    const publicIP = await getPublicIP();
    if (!publicIP) {
      console.error("  Could not determine public IP address.");
      process.exit(1);
    }
    url = `http://${publicIP}:${port}`;
    label = "Public";
  } else if (network === "local") {
    const ips = getLocalIPs();
    const ip = ips[0]?.address ?? "localhost";
    url = `http://${ip}:${port}`;
    label = "Local Network";
    // Other adapters are printed so a wrong guess is visible and fixable
    // instead of silently producing a QR that does not open.
    alternatives = ips
      .slice(1)
      .filter((candidate) => !VIRTUAL_ADAPTER.test(candidate.name))
      .map((candidate) => `http://${candidate.address}:${port}  (${candidate.name})`);
  } else if (/^https?:\/\//i.test(network)) {
    url = network.replace(/\/+$/, "");
    label = "Public URL";
  } else {
    url = `http://${network}:${port}`;
    label = "Custom";
  }

  console.log(`\n  ${label}  ${url}\n`);
  if (alternatives.length > 0) {
    console.log("  Other local addresses:");
    for (const alt of alternatives) console.log(`    ${alt}`);
    console.log("");
  }
  if (label === "Local Network" && process.platform === "win32") {
    console.log(
      "  Phone cannot connect? Allow Node.js on Private networks in Windows Defender Firewall,\n" +
        "  and check the router is not using AP/client isolation. For access outside the house\n" +
        "  use --public-url with a tunnel (playit.gg or Cloudflare Tunnel).\n"
    );
  }

  const qrCode = await new Promise<string>((resolve) => {
    qrcode.generate(url, { small: true }, (code: string) => {
      resolve(code.trimEnd());
    });
  });

  console.log(qrCode);
}

export function maybeCaffeinate(enabled: boolean): number | null {
  if (!enabled) return null;
  try {
    execSync("which caffeinate", { stdio: "ignore" });
  } catch {
    return null;
  }
  const hours = 8;
  const seconds = hours * 60 * 60;
  const child = spawn("caffeinate", ["-t", String(seconds)], {
    detached: true,
    stdio: "ignore",
  });
  child.unref();
  console.log(`  caffeinate: running for ${hours}h (pid ${child.pid})`);
  return child.pid ?? null;
}

export function killCaffeinate(pid: number | null): void {
  if (pid === null) return;
  try {
    process.kill(pid);
  } catch {
    // already gone
  }
}

// --- Session Store ---

export interface StoredEvent {
  seq: number;
  type: string;
  [key: string]: unknown;
}

export interface PendingPermission {
  resolve: (result: any) => void;
  input: any;
  toolName: string;
  toolUseID: string;
  // sdk session that originally raised the permission. Differs from store.sdkSessionId
  // when an opencode subagent (child session) asked it.
  askedBySdkSessionId?: string;
}

export type PermissionMode = "ask-permissions" | "allow-all-edits" | "yolo";

export const EDIT_TOOLS = new Set(["Edit", "Write", "NotebookEdit"]);

export const TOOL_BLACKLIST: Record<"claude-code" | "opencode" | "codex", Set<string>> = {
  "claude-code": new Set(["ExitPlanMode", "AskUserQuestion"]),
  "opencode": new Set(),
  "codex": new Set(),
};

/**
 * Bot presets describe permissions in the hub's words; sessions want a
 * PermissionMode (and, for plan, a run mode). Keep the two vocabularies in sync
 * here — a preset value with no translation silently ends up asking for
 * everything.
 *
 * `ask-permissions` has no meaning on codex: `codex exec` has no channel to ask
 * on and pins its approval policy to `never`, so the mode would leave the bot in
 * a read-only sandbox that can never act and never prompts. Codex bots get the
 * workspace-write sandbox instead, and the UI names the sandbox rather than
 * claiming an approval step that cannot happen.
 */
export function botPermissionToSession(
  botMode: "ask-permissions" | "auto-approve" | "plan",
  agent: "claude-code" | "opencode" | "codex"
): { permissionMode: PermissionMode; mode?: "plan" | "build" } {
  switch (botMode) {
    case "auto-approve": return { permissionMode: "yolo" };
    case "plan": return { permissionMode: "yolo", mode: "plan" };
    default: return { permissionMode: agent === "codex" ? "allow-all-edits" : "ask-permissions" };
  }
}

export function shouldAutoApprove(
  agent: "claude-code" | "opencode" | "codex",
  toolName: string,
  mode: PermissionMode
): boolean {
  if (mode === "ask-permissions") return false;
  if (TOOL_BLACKLIST[agent].has(toolName)) return false;
  if (mode === "yolo") return true;
  if (mode === "allow-all-edits") return EDIT_TOOLS.has(toolName);
  return false;
}

/** One live subagent: the `task` tool call that spawned it and its state. */
export interface SessionSubagent {
  parentToolUseId: string;
  childSessionId: string;
  agent?: string;
  title?: string;
  status: "running" | "completed" | "error";
}

export interface SessionStore {
  gitbotId: string;
  sdkSessionId: string | null;
  agent: "claude-code" | "opencode" | "codex";
  repoPath: string;
  model?: string;
  /** OpenCode reasoning variant ("low", "high", …), applied per message. */
  variant?: string;
  mode?: "plan" | "build";
  permissionMode: PermissionMode;
  seq: number;
  events: StoredEvent[];
  status: "running" | "done" | "error";
  emitter: EventEmitter;
  abortController: AbortController | null;
  pendingPermissions: Map<string, PendingPermission>;
  cleanupTimer: ReturnType<typeof setTimeout> | null;
  // Most recent in-flight Task tool callID. Child-session events route here as parent_tool_use_id.
  lastTaskToolUseId?: string;
  // Bot hub: the thread this session belongs to, and the preset driving it.
  threadId?: string;
  botPreset?: BotPreset;
  // Cloud mode: GitHub user id owning this session (BYOK keys under users/<id>/).
  cloudUser?: string;
  // Attachments for the turn about to run. Kept off the SSE event (which
  // carries only metadata) so a multi-MB data URL never reaches every client.
  pendingAttachments?: import("./attachments").PendingAttachment[];
  /** When the current turn started; used to reconcile a lost terminal event. */
  turnStartedAt?: number;
  /** Live subagents of this turn, keyed by the parent `task` call id. */
  subagents?: Map<string, SessionSubagent>;
  /** Child opencode session id → parent `task` call id. */
  childToParentTool?: Map<string, string>;
  /** Active entry of a routing group (`group:<id>`), if this session uses one. */
  routing?: { groupId: string; index: number };
  /** The provider/model actually in use, when it differs from `model` (a group ref). */
  activeModel?: string;
  /** Body pieces of the current turn, kept so a quota error can re-prompt on the next model. */
  turnRequest?: { parts: any[]; variant?: string; mode?: string; system?: string; tools?: Record<string, boolean>; agent?: string };
  /** True once the assistant produced text this turn: a late error must not re-prompt in that case. */
  turnHadOutput?: boolean;
  /** Guards against two terminal error events racing each other. */
  failoverInFlight?: boolean;
  /** Last cumulative token total seen per assistant message, for ledger deltas. */
  ledgerTotals?: Map<string, number>;
  /**
   * OpenCode's own retry state for the running turn, as it reports it over
   * `session.status`. `since` is when this particular streak began: a retry
   * that never ends is what used to leave a turn spinning forever.
   */
  retry?: { attempt: number; message: string; since: number };
  /**
   * Epoch ms until which idle events are ignored. Breaking a retry loop means
   * aborting the session, and that abort emits its own idle — closing the turn
   * on it would report "done" for a reply that was never written.
   */
  recoverUntil?: number;
  /**
   * Epoch ms until which errors are ignored, for the same reason: an abort
   * GitBot issued itself (retry escalation, degenerate output, stalled turn)
   * comes back as an "Aborted Retry" error. Rotating on that would skip a
   * healthy model — the failure was ours, not the model's.
   */
  selfAbortUntil?: number;
  /**
   * Assistant messages whose `error` GitBot already acted on. `message.updated`
   * repeats for every part of a message, so the same failure would otherwise be
   * handled — and the routing group rotated — once per update.
   */
  handledErrorMsgIds?: Set<string>;
  /**
   * The sentence the current turn is doing ("Thinking…", "Running Bash…").
   * Kept server-side so the bot rail can show every bot's real state, not just
   * the one whose chat happens to be open.
   */
  activity?: string;
  /**
   * Epoch ms of the last event this turn emitted. The busy-stall watchdog
   * reads it: a session OpenCode still calls "busy" but that has been silent
   * for far too long is a provider call that will never return.
   */
  lastEventAt?: number;
}

/** The parts of a bot that shape the agent run. Mirrors fields on Bot in bot-store. */
export interface BotPreset {
  id: string;
  name: string;
  instructions: string;
  allowedTools?: string[];
  disallowedTools?: string[];
  /** Set only on a setup thread: what this bot needs the machine to have. */
  setupInstructions?: string;
  /** True while this run is the machine-preparation run rather than the bot's job. */
  setup?: boolean;
  /**
   * The bot's skills, already resolved against the thread's repo. Only the
   * index reaches the prompt: name, description and the path to read.
   */
  skills?: { name: string; description: string; path: string; missing?: boolean }[];
  /** Sampling temperature, applied on harnesses that take one (OpenCode). */
  temperature?: number;
  /** Tool switches in OpenCode's shape, applied on top of the allow-list. */
  tools?: Record<string, boolean>;
}

export const sessions = new Map<string, SessionStore>();

// --- Global permissions stream ---

export const permissionsEmitter = new EventEmitter();

export interface PermissionDumpItem {
  sessionId: string;
  sdkSessionId: string | null;
  agent: "claude-code" | "opencode" | "codex";
  repoPath: string;
  repoName: string;
  toolUseID: string;
  toolName: string;
  input: any;
}

export function buildPermissionsDump(): PermissionDumpItem[] {
  const items: PermissionDumpItem[] = [];
  for (const store of sessions.values()) {
    const repoName = store.repoPath.split("/").filter(Boolean).pop() ?? store.repoPath;
    for (const perm of store.pendingPermissions.values()) {
      items.push({
        sessionId: store.gitbotId,
        sdkSessionId: store.sdkSessionId,
        agent: store.agent,
        repoPath: store.repoPath,
        repoName,
        toolUseID: perm.toolUseID,
        toolName: perm.toolName,
        input: perm.input,
      });
    }
  }
  return items;
}

export type SessionStatus = "running" | "awaiting_permissions" | "done" | "error";

export interface SessionSummaryItem {
  gitbotId: string;
  sessionId: string | null;
  status: SessionStatus;
}

export function buildSessionsDump(): SessionSummaryItem[] {
  return [...sessions.values()].map(store => ({
    gitbotId: store.gitbotId,
    sessionId: store.sdkSessionId,
    status: store.pendingPermissions.size > 0 ? "awaiting_permissions" : store.status,
  }));
}

export function notifyPermissionsChanged(): void {
  permissionsEmitter.emit("update", buildPermissionsDump(), buildSessionsDump());
}

export function createSession(
  gitbotId: string,
  agent: "claude-code" | "opencode" | "codex",
  repoPath: string,
  model?: string,
  mode?: SessionStore["mode"],
  permissionMode?: PermissionMode,
  bot?: { threadId?: string; preset?: BotPreset }
): SessionStore {
  const store: SessionStore = {
    gitbotId,
    sdkSessionId: null,
    agent,
    repoPath,
    model,
    mode,
    permissionMode: permissionMode ?? "ask-permissions",
    seq: 0,
    events: [],
    status: "running",
    emitter: new EventEmitter(),
    abortController: null,
    pendingPermissions: new Map(),
    cleanupTimer: null,
    threadId: bot?.threadId,
    botPreset: bot?.preset,
  };
  sessions.set(gitbotId, store);
  return store;
}

// GIT-245: idle-session cleanup with a cap, for the 2c/4GB VM. Finished
// sessions used to stay in memory until the process died (sessions + their
// events + usage maps). Now: after a turn ends, the session is dropped
// IDLE_TTL_MS later (a chat reattaches by thread; a new turn recreates the
// store), and if the map still grows past SESSIONS_MAX the oldest finished
// ones are evicted first. Running sessions are never touched.
const IDLE_TTL_MS = Number(process.env.GITBOT_SESSION_IDLE_MS ?? 15 * 60_000);
const SESSIONS_MAX = Number(process.env.GITBOT_SESSIONS_MAX ?? 200);

function dropSession(store: SessionStore): void {
  if (store.status === "running") return;
  sessions.delete(store.gitbotId);
  store.events.length = 0;
  store.emitter.removeAllListeners();
  releaseUsage(store.gitbotId);
}

export function scheduleCleanup(store: SessionStore): void {
  if (store.cleanupTimer) clearTimeout(store.cleanupTimer);
  const ttl = Number.isFinite(IDLE_TTL_MS) && IDLE_TTL_MS > 0 ? IDLE_TTL_MS : 0;
  store.cleanupTimer = setTimeout(() => {
    store.cleanupTimer = null;
    dropSession(store);
  }, ttl);
  store.cleanupTimer.unref?.();

  if (Number.isFinite(SESSIONS_MAX) && SESSIONS_MAX > 0 && sessions.size > SESSIONS_MAX) {
    const finished = [...sessions.values()]
      .filter((s) => s.status !== "running")
      .sort((a, b) => (a.lastEventAt ?? 0) - (b.lastEventAt ?? 0));
    let excess = sessions.size - SESSIONS_MAX;
    for (const s of finished) {
      if (excess <= 0) break;
      if (s.cleanupTimer) clearTimeout(s.cleanupTimer);
      dropSession(s);
      excess -= 1;
    }
  }
}

export function emitEvent(store: SessionStore, type: string, data: Record<string, unknown>): void {
  // One place records what the turn is doing, so a client that is not looking
  // at this bot still knows it is working (see `GET /runs`).
  const sentence = activitySentence(type, data);
  if (sentence === null) store.activity = undefined;
  else if (sentence !== undefined) store.activity = sentence;

  const seq = ++store.seq;
  const event: StoredEvent = { seq, type, ...data };
  store.events.push(event);
  store.lastEventAt = Date.now();
  store.emitter.emit("event", event);
}

/**
 * Turns an event into the one-word-plus-object sentence the rail shows, or
 * `undefined` when the event says nothing about activity. Terminal events clear
 * it. Unknown statuses are left alone so a status GitBot does not model cannot
 * silently make a working bot look idle.
 */
function activitySentence(type: string, data: Record<string, unknown>): string | null | undefined {
  if (type === "done" || type === "error") return null;
  if (type === "status") {
    if (data.status === "thinking") return "Thinking…";
    if (data.status === "retry") return "Retrying…";
    return undefined;
  }
  if (type === "permission_request") return "Waiting for your approval…";
  if (type === "tool_use") {
    const raw = typeof data.tool_name === "string" ? data.tool_name.trim() : "";
    if (!raw) return "Working…";
    // OpenCode reports lowercase ids ("bash"); the rail maps on capitalised
    // tool names, so normalise here rather than teaching every client both.
    return `Running ${raw.charAt(0).toUpperCase()}${raw.slice(1)}…`;
  }
  if (type === "assistant") return "Thinking…";
  return undefined;
}


// --- HTTP Server ---

export async function createHttpServer(opts: {
  portOverride?: number;
  caffeinate: boolean;
  network: string;
  label: string;
}): Promise<{ server: http.Server; PORT: number; caffeinatePid: number | null }> {
  const caffeinatePid = maybeCaffeinate(opts.caffeinate);
  console.log(`  workspace: ${process.cwd()}`);

  let PORT: number;
  if (opts.portOverride !== undefined) {
    PORT = opts.portOverride;
    console.log(`  port: ${PORT} (specified)`);
  } else {
    try {
      PORT = await findAvailablePort(PORT_RANGE_START, PORT_RANGE_END);
      console.log(`  port: ${PORT} (auto-selected from ${PORT_RANGE_START}–${PORT_RANGE_END})`);
    } catch {
      console.error(`\n  No available port found in range ${PORT_RANGE_START}–${PORT_RANGE_END}.`);
      console.error(`  Try stopping other gitbot sessions, or run with -p to specify a port.\n`);
      process.exit(1);
    }
  }

  const server = http.createServer();

  const bindAddress = opts.network === "local" ? "127.0.0.1" : undefined;
  server.on("request", (req, res) => {
    const uiFile = uiFileFor(req.method, req.url);
    if (uiFile) {
      serveUiFile(req, res, uiFile);
    } else if (!uiAvailable() && req.method === "GET" && ["/", ""].includes((req.url ?? "/").split("?")[0])) {
      // Only reachable when running from source: published builds always carry the UI.
      res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("The gitbot web UI has not been built. Run `npm run build` in the gitbot repo, then restart.\n");
    }
    // All other routes handled by server.ts listener
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(`\n  Port ${PORT} is not available.`);
      if (opts.portOverride !== undefined) {
        console.error(`  Please choose a different port with -p, or run without -p to auto-select one.\n`);
      } else {
        console.error(`  Try stopping other gitbot sessions, or run with -p to specify a port.\n`);
      }
      process.exit(1);
    }
    throw err;
  });

  await new Promise<void>((resolve) => {
    server.listen(PORT, bindAddress, async () => {
      await showQR(opts.network, PORT);
      resolve();
    });
  });

  return { server, PORT, caffeinatePid };
}

export function setupShutdown(cleanup: () => void, caffeinatePid: number | null): void {
  const shutdown = () => {
    console.log("\nShutting down...");
    killCaffeinate(caffeinatePid);
    cleanup();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  process.on("exit", () => killCaffeinate(caffeinatePid));
  process.on("uncaughtException", (err) => {
    console.error("Uncaught exception:", err);
    killCaffeinate(caffeinatePid);
    process.exit(1);
  });
  process.on("unhandledRejection", (reason) => {
    console.error("[gitbot] unhandledRejection — process kept alive:", reason);
  });
}

// --- SSE helper ---

export function sseHeaders(): Record<string, string> {
  return {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-cache",
    "Connection": "keep-alive",
    "Access-Control-Allow-Origin": "*",
  };
}

export function writeSseEvent(
  res: IResponse,
  event: StoredEvent
): void {
  if (res.writableEnded) return;
  res.write(`id: ${event.seq}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
}

/**
 * SSE comment every 25 s. Cloudflare Tunnel closes an origin-silent stream at
 * 125 s (Error 524); the comment keeps it alive and clients ignore it.
 * Returns the stop function: call it on turn end and on client close.
 */
export function startSseHeartbeat(
  res: IResponse,
  ms: number = Number(process.env.GITBOT_SSE_HEARTBEAT_MS ?? 25_000)
): () => void {
  if (!Number.isFinite(ms) || ms <= 0) return () => {};
  const timer = setInterval(() => {
    if (res.writableEnded || res.destroyed) return;
    res.write(": ping\n\n");
  }, ms);
  timer.unref?.();
  return () => clearInterval(timer);
}

// --- Route helpers ---

export function parseQuery(url: string): Record<string, string> {
  const idx = url.indexOf("?");
  if (idx === -1) return {};
  const params: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(url.slice(idx + 1))) {
    params[k] = v;
  }
  return params;
}

export function parsePathParam(url: string, prefix: string): string | null {
  const path = url.split("?")[0];
  if (!path.startsWith(prefix)) return null;
  return path.slice(prefix.length) || null;
}

export function jsonOk(res: IResponse, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(data);
}

/** `extra` rides alongside the message for errors the client acts on, not just shows. */
export function jsonError(
  res: IResponse,
  status: number,
  message: string,
  extra?: Record<string, unknown>
): void {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: message, ...extra }));
}

export function readBody(req: IRequest): Promise<any> {
  return new Promise((resolve, reject) => {
    let raw = "";
    req.on("data", (chunk) => { raw += chunk; });
    req.on("end", () => {
      try { resolve(JSON.parse(raw)); } catch (err) {
        // A corrupt body must not look like an empty one: routes went on with
        // `{}` and a PATCH would "succeed" without applying anything.
        reject(new Error("Invalid JSON in request body"));
      }
    });
    req.on("error", reject);
  });
}

/**
 * Reads the body as JSON, answering 400 on the spot when it does not parse.
 * Returns null after replying; every route must check and bail, the way it
 * already does for any other validation error.
 */
export async function readJsonBody(req: IRequest, res: IResponse): Promise<any> {
  try {
    return await readBody(req);
  } catch (err: any) {
    jsonError(res, 400, err?.message ?? "Invalid JSON in request body");
    return null;
  }
}

// --- Workspace REST handlers ---

export async function handleWorkspaceRoutes(
  req: IRequest,
  res: IResponse,
  workspaceCwd: string,
  availableAgents: string[],
): Promise<boolean> {
  const url = req.url ?? "/";
  const method = req.method ?? "GET";
  const path = url.split("?")[0];
  const query = parseQuery(url);

  if (method === "GET" && path === "/health") {
    jsonOk(res, { status: "ok", cwd: workspaceCwd, serverVersion: SERVER_VERSION, clientVersionRange: CLIENT_VERSION_RANGE });
    return true;
  }

  if (method === "GET" && path === "/agents") {
    jsonOk(res, { agents: availableAgents });
    return true;
  }

  if (method === "GET" && path === "/repos") {
    const repos = await listRepos(workspaceCwd);
    jsonOk(res, { repos });
    return true;
  }

  if (method === "GET" && path === "/repos/details") {
    const repoPath = query.repoPath;
    if (!repoPath) { jsonError(res, 400, "repoPath is required"); return true; }
    try {
      const details = getRepoDetails(repoPath);
      jsonOk(res, details);
    } catch (err: any) {
      jsonError(res, 500, err?.message ?? "Failed to get repo details");
    }
    return true;
  }

  if (method === "POST" && path === "/repos/clone") {
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    const { url: cloneUrl } = body;
    if (!cloneUrl) { jsonError(res, 400, "url is required"); return true; }
    try {
      const clonedPath = cloneRepo(cloneUrl, workspaceCwd);
      const { basename } = await import("path");
      jsonOk(res, { path: clonedPath, name: basename(clonedPath) });
    } catch (err: any) {
      jsonError(res, 500, err?.message ?? "Clone failed");
    }
    return true;
  }

  if (method === "POST" && path === "/folders") {
    const body = await readJsonBody(req, res);
    if (body === null) return true;
    const { name } = body;
    if (!name) { jsonError(res, 400, "name is required"); return true; }
    try {
      const createdPath = await createFolder(name, workspaceCwd);
      const { basename } = await import("path");
      jsonOk(res, { path: createdPath, name: basename(createdPath) });
    } catch (err: any) {
      jsonError(res, 500, err?.message ?? "Create failed");
    }
    return true;
  }

  // GET /browse?path= — subdirectories only, for the folder picker. Defaults to
  // the workspace, but roams the whole filesystem from there.
  if (method === "GET" && path === "/browse") {
    try {
      jsonOk(res, await browseDirs(query.path ?? workspaceCwd, workspaceCwd));
    } catch (err: any) {
      jsonError(res, 400, err?.message ?? "Failed to browse directory");
    }
    return true;
  }

  if (method === "GET" && path === "/dir") {
    const repoPath = query.repoPath;
    if (!repoPath) { jsonError(res, 400, "repoPath is required"); return true; }
    const targetPath = query.path ?? repoPath;
    try {
      const entries = await listDir(targetPath, repoPath);
      jsonOk(res, { entries });
    } catch (err: any) {
      jsonError(res, 400, err?.message ?? "Failed to list directory");
    }
    return true;
  }

  if (method === "GET" && path === "/browse/files") {
    const targetPath = query.path ?? workspaceCwd;
    try {
      jsonOk(res, await listAnyDir(targetPath));
    } catch (err: any) {
      jsonError(res, 400, err?.message ?? "Failed to list directory");
    }
    return true;
  }

  if (method === "GET" && path === "/file") {
    const repoPath = query.repoPath;
    const filePath = query.path;
    if (!repoPath) { jsonError(res, 400, "repoPath is required"); return true; }
    if (!filePath) { jsonError(res, 400, "path is required"); return true; }
    try {
      const { content, size } = await readFile(filePath, repoPath);
      jsonOk(res, { content, size });
    } catch (err: any) {
      jsonError(res, 400, err?.message ?? "Failed to read file");
    }
    return true;
  }

  if (method === "GET" && path === "/diffs") {
    const repoPath = query.repoPath ?? workspaceCwd;
    let diff = "";
    try {
      diff = execSync("git diff HEAD", { cwd: repoPath, encoding: "utf-8", maxBuffer: 10 * 1024 * 1024 });
    } catch {
      diff = "";
    }

    // Append untracked (never-committed) files as synthetic diffs
    try {
      const { readFileSync, statSync } = await import("fs");
      const { join } = await import("path");
      const untrackedRaw = execSync("git ls-files --others --exclude-standard", {
        cwd: repoPath,
        encoding: "utf-8",
      }).trim();
      for (const file of untrackedRaw.split("\n").filter(Boolean)) {
        try {
          const fullPath = join(repoPath, file);
          if (statSync(fullPath).size > 1024 * 1024) continue; // skip files > 1 MB
          const content = readFileSync(fullPath, "utf-8");
          const lines = content.split("\n");
          if (lines[lines.length - 1] === "") lines.pop();
          const hunkLines = lines.map((l) => `+${l}`).join("\n");
          diff += `\ndiff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${hunkLines}\n`;
        } catch {
          // binary or unreadable — skip
        }
      }
    } catch {
      // git ls-files unavailable — skip untracked
    }

    jsonOk(res, { diff });
    return true;
  }

  return false;
}

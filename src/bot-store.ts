import { randomUUID } from "crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, statSync } from "fs";
import { basename, join } from "path";
import { homedir } from "os";

// --- Types ---

/** Machine-local: setup is about this computer, not about the bot's definition. */
export type SetupStatus = "pending" | "complete" | "failed";

/** The coding harnesses a bot can run on. */
export const BOT_AGENTS = ["claude-code", "opencode", "codex"] as const;
export type BotAgent = (typeof BOT_AGENTS)[number];

/** Bots and threads saved before the field existed all ran on Claude Code. */
export const DEFAULT_BOT_AGENT: BotAgent = "claude-code";

export function isBotAgent(value: unknown): value is BotAgent {
  return typeof value === "string" && (BOT_AGENTS as readonly string[]).includes(value);
}

export interface Bot {
  id: string;
  name: string;
  description: string;
  emoji: string;
  /** Appended to Claude Code's own system prompt. This is the bot's job description. */
  instructions: string;
  /** The harness this bot runs on. Undefined on older records: Claude Code. */
  agent?: BotAgent;
  /**
   * What this bot needs on a machine before it can work — "ffmpeg must be on
   * PATH", "run npm install in the repo". Travels with the bot when shared, and
   * is run once, on this machine, in a thread of its own. Blank means the bot
   * works anywhere and no setup run happens.
   */
  setupInstructions?: string;
  /** Where this machine stands on that setup. Undefined when there is none to do. */
  setupStatus?: SetupStatus;
  /** The thread the setup run lives in, so it can be reopened and rejoined. */
  setupThreadId?: string;
  model?: string;
  /** Default working directory for new threads. Threads may override. */
  repoPath?: string;
  permissionMode: "ask-permissions" | "auto-approve" | "plan";
  allowedTools?: string[];
  disallowedTools?: string[];
  /**
   * Skills this bot may use, as ids from `src/skills.ts` (`<source>:<name>`).
   * Only the index rides in the system prompt; the agent reads the SKILL.md
   * when a task matches it. Undefined means "no skills", exactly as before.
   */
  skills?: string[];
  /**
   * Sampling temperature for this bot, carried over from its agent definition
   * (a QA agent runs cold, a coder runs warmer). OpenCode only: it is the one
   * harness that takes a temperature per agent.
   */
  temperature?: number;
  /**
   * Tool switches from the agent definition, OpenCode's shape
   * (`{ write: false, edit: false }`). Applied on top of `allowedTools`, so a
   * read-only agent stays read-only without relying on the model to comply.
   */
  tools?: Record<string, boolean>;
  /** The `~/.config/opencode/agent` file this bot was imported from, for re-import. */
  agentSource?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Thread {
  id: string;
  botId: string;
  /** A setup thread prepares the machine; it runs before any chat thread may. */
  kind?: "chat" | "setup";
  /**
   * The harness this thread's conversation lives in, fixed by its first turn. A
   * session id only means something to the agent that issued it, so a thread
   * keeps its agent even if the bot is later switched to another one.
   */
  agent?: BotAgent;
  /** The agent's own session id — the resume handle. Null until the first turn completes. */
  sdkSessionId: string | null;
  /**
   * Set when the user aborts a turn: the current sdkSessionId is dead (OpenCode
   * keeps answering "Aborted Retry"), so the next turn must create a fresh
   * session instead of resuming it. The old id is kept until then so the chat
   * can still show the aborted turn's history (GIT-CHAT-3).
   */
  replaceSessionOnNextTurn?: boolean;
  /**
   * Text snapshot of the conversation in the session killed by an abort. The
   * chat shows it above the new session's messages and the first prompt on the
   * fresh session carries it, so an abort no longer orphans the history.
   */
  handoff?: {
    sessionId: string;
    summary: string;
    createdAt: string;
    /** True once the summary has been injected into the fresh session. */
    injected?: boolean;
  };
  title: string;
  /** True while the title is still auto-derived, so a later turn may improve it. */
  titleIsAuto?: boolean;
  repoPath: string;
  preview: string;
  messageCount: number;
  /** Routing group entry this thread last used, so the next turn resumes there. */
  routing?: { groupId: string; index: number };
  createdAt: string;
  updatedAt: string;
}

export type NewBot = Partial<Bot> & Pick<Bot, "name">;

// --- Storage ---
// Two JSON files under ~/.gitbot. Small collections, read fully and written atomically.
// All access goes through this module so the backing store can be swapped later.

// Resuelve el almacén de datos (bots, threads, routing-groups, ledger, lock).
// Prioridad:
//  1. GITBOT_DATA_DIR / GRASS_DATA_DIR: override explícito del usuario.
//  2. --bootstrap / -b: fuerza el .gitbot del cwd, creándolo si hace falta.
//     Si no, un ~/.gitbot global existente ganaba y el bootstrap se saltaba
//     porque ya había bots ajenos al proyecto (GIT-CORE-2B).
//  3. .gitbot dentro del cwd: cada proyecto tiene su propio almacén cuando
//     arranca gitbot desde su carpeta. Así no se mezclan bots de proyectos
//     distintos.
//  4. ~/.gitbot: almacén global del usuario (comportamiento histórico).
//  5. ~/.grass: ubicación pre-rename, solo si ~/.gitbot no existe.
function resolveDataDir(): string {
  if (process.env.GITBOT_DATA_DIR) {
    const dir = process.env.GITBOT_DATA_DIR;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return dir;
  }
  if (process.env.GRASS_DATA_DIR) {
    const dir = process.env.GRASS_DATA_DIR;
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
    return dir;
  }

  const local = join(process.cwd(), ".gitbot");

  // `gitbot start --bootstrap` must seed THIS project, not the user's global
  // store. dataDir() is computed at module load (before Commander parses the
  // flag), so read process.argv directly. Env vars above still win.
  const wantsBootstrap =
    process.argv.includes("--bootstrap") || process.argv.includes("-b");
  if (wantsBootstrap) {
    if (!existsSync(local)) mkdirSync(local, { recursive: true });
    return local;
  }

  if (existsSync(local)) return local;

  const current = join(homedir(), ".gitbot");
  if (existsSync(current)) return current;

  const legacy = join(homedir(), ".grass");
  if (existsSync(legacy)) return legacy;

  // Ninguno existe: crear .gitbot en el cwd para aislar este proyecto.
  // Así `gitbot start` en un proyecto nuevo funciona sin crear nada a mano.
  if (!existsSync(local)) mkdirSync(local, { recursive: true });
  return local;
}

const DATA_DIR = resolveDataDir();

/** The resolved gitbot data directory, shared by other modules that persist state. */
export function dataDir(): string {
  return DATA_DIR;
}
const BOTS_FILE = join(DATA_DIR, "bots.json");
const THREADS_FILE = join(DATA_DIR, "threads.json");
const MODELS_FILE = join(DATA_DIR, "models.local.json");
const GITIGNORE_FILE = join(DATA_DIR, ".gitignore");

// Split portable (in Git) vs machine-local (ignored): see CLOUD-MASTERPLAN §4.
const LOCAL_IGNORES = [
  "threads.json",
  "routing-groups.json",
  "routing-ledger.json",
  "server.lock",
  "opencode-v1-data/",
  "models.local.json",
  "keys.enc",
  "magpie-probe.json",
  "magpie-models.json",
  "MAGPIE-MODELS.md",
  "mcp.json",
  // `skills/` is NOT here: when the data dir is the project's .gitbot, that
  // folder is the PORTABLE root (.gitbot/skills/) and must live in Git (§4,
  // GIT-SKILLS-8). It is only ignored in the machine-local mirror case, below.
];

/** Machine-local fields of a Bot. They never ride in bots.json; they live in models.local.json. */
type LocalBotFields = Pick<Bot, "model" | "repoPath" | "setupStatus" | "setupThreadId">;
interface ModelsLocal {
  defaultModel?: string;
  bots: Record<string, Partial<LocalBotFields>>;
}

function localFields(bot: Partial<LocalBotFields>): Partial<LocalBotFields> {
  const out: Partial<LocalBotFields> = {};
  for (const k of ["model", "repoPath", "setupStatus", "setupThreadId"] as const) {
    if (bot[k] !== undefined) (out as any)[k] = bot[k];
  }
  return out;
}

function readModelsLocal(): ModelsLocal {
  // Same mtime-cached read as bots.json (GIT-245): listBots() merges both
  // files, so parsing this one on every call doubled the hot-path cost.
  let parsed: any;
  try {
    const stat = statSync(MODELS_FILE);
    const hit = collectionCache.get(MODELS_FILE);
    if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) {
      parsed = hit.items[0];
    } else {
      parsed = JSON.parse(readFileSync(MODELS_FILE, "utf-8"));
      collectionCache.set(MODELS_FILE, { mtimeMs: stat.mtimeMs, size: stat.size, items: [parsed] });
    }
  } catch {
    return { bots: {} };
  }
  return {
    defaultModel: typeof parsed?.defaultModel === "string" ? parsed.defaultModel : undefined,
    bots: parsed?.bots && typeof parsed.bots === "object" ? parsed.bots : {},
  };
}

/**
 * Moves local fields still inline in bots.json into models.local.json (local
 * wins), so the portable file ends clean. No-op on an already split store.
 */
function migrateLegacyLocal(): void {
  const raw = readCollection<Bot>(BOTS_FILE);
  const legacy = raw.filter((b) => localFields(b) && Object.keys(localFields(b)).length);
  if (!legacy.length) return;
  const local = readModelsLocal();
  for (const bot of legacy) local.bots[bot.id] = { ...localFields(bot), ...(local.bots[bot.id] ?? {}) };
  writeModelsLocal(local);
  writeBots(raw);
}

function writeModelsLocal(local: ModelsLocal): void {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${MODELS_FILE}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(local, null, 2), "utf-8");
  renameSync(tmp, MODELS_FILE);
  try {
    const stat = statSync(MODELS_FILE);
    collectionCache.set(MODELS_FILE, { mtimeMs: stat.mtimeMs, size: stat.size, items: [local] });
  } catch {
    collectionCache.delete(MODELS_FILE);
  }
}

/** bots.json on disk keeps only portable fields; local ones are stripped before writing. */
function writeBots(bots: Bot[]): void {
  const portable = bots.map((b) => {
    const { model: _m, repoPath: _r, setupStatus: _s, setupThreadId: _t, ...rest } = b;
    return rest;
  });
  writeCollection(BOTS_FILE, portable);
}

/**
 * Reads bots.json and merges models.local.json on top: local values win, with
 * fallback to a legacy value still sitting in bots.json (migration in place).
 * `withLocal=false` is the portable projection (what would be committed).
 */
function loadBots(withLocal = true): Bot[] {
  const raw = readCollection<Bot>(BOTS_FILE);
  if (!withLocal) return raw.map((b) => {
    const { model: _m, repoPath: _r, setupStatus: _s, setupThreadId: _t, ...rest } = b;
    return rest as Bot;
  });
  const local = readModelsLocal();
  return raw.map((bot) => {
    const override = local.bots[bot.id] ?? {};
    const model = override.model ?? bot.model ?? local.defaultModel;
    const repoPath = override.repoPath ?? bot.repoPath;
    const setupStatus = override.setupStatus ?? bot.setupStatus;
    const setupThreadId = override.setupThreadId ?? bot.setupThreadId;
    return {
      ...bot,
      ...(model !== undefined ? { model } : {}),
      ...(repoPath !== undefined ? { repoPath } : {}),
      ...(setupStatus !== undefined ? { setupStatus } : {}),
      ...(setupThreadId !== undefined ? { setupThreadId } : {}),
    } as Bot;
  });
}

/**
 * The machine-local skills mirror (<dataDir>/skills) only needs an ignore entry
 * when dataDir is NOT the project's `.gitbot` — there, `.gitbot/skills/` is
 * portable and shared in Git (CLOUD-MASTERPLAN §4, GIT-SKILLS-8), and the root
 * .gitignore's `/.gitbot` covers local checkouts. When dataDir is a separate
 * store (~/.gitbot, GITBOT_DATA_DIR=…/data), the mirror sits outside the repo
 * anyway, except in the odd case of a data dir nested inside another repo —
 * the entry costs nothing and protects that.
 */
function dataIgnores(): string[] {
  const isProjectDotGitbot = DATA_DIR === join(process.cwd(), ".gitbot");
  return isProjectDotGitbot ? LOCAL_IGNORES : [...LOCAL_IGNORES, "skills/"];
}

/** Idempotent: writes .gitbot/.gitignore only when it is missing or outdated. */
function ensureDataGitignore(): void {
  const want = "# Auto-generated by gitbot: machine-local state, never commit\n" + dataIgnores().join("\n") + "\n";
  try {
    if (existsSync(GITIGNORE_FILE) && readFileSync(GITIGNORE_FILE, "utf-8") === want) return;
    writeFileSync(GITIGNORE_FILE, want, "utf-8");
  } catch (err: any) {
    console.error(`[bot-store] could not write ${GITIGNORE_FILE}: ${err.message}`);
  }
}
// GIT-245: per-file parse cache keyed by mtime+size. A GET /bots used to read
// and JSON.parse bots.json + models.local.json on every call; on the VM that is
// the hottest path. A file changed by another writer (or this one) moves its
// mtime/size and reloads. The returned array is shared: callers must not mutate
// it in place (they map/sort/filter into new arrays today).
const collectionCache = new Map<string, { mtimeMs: number; size: number; items: any[] }>();

ensureDataGitignore();
migrateLegacyLocal();

export function readCollection<T>(file: string): T[] {
  let stat: { mtimeMs: number; size: number };
  try {
    stat = statSync(file);
  } catch {
    collectionCache.delete(file);
    return [];
  }
  const hit = collectionCache.get(file);
  if (hit && hit.mtimeMs === stat.mtimeMs && hit.size === stat.size) return hit.items as T[];
  try {
    const parsed = JSON.parse(readFileSync(file, "utf-8"));
    const items = Array.isArray(parsed) ? parsed : [];
    collectionCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, items });
    return items as T[];
  } catch (err: any) {
    console.error(`[bot-store] could not read ${file}: ${err.message}`);
    return [];
  }
}

export function writeCollection<T>(file: string, items: T[]): void {
  if (!existsSync(DATA_DIR)) mkdirSync(DATA_DIR, { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(items, null, 2), "utf-8");
  renameSync(tmp, file);
  // Keep the cache in sync without waiting for the next stat round-trip.
  try {
    const stat = statSync(file);
    collectionCache.set(file, { mtimeMs: stat.mtimeMs, size: stat.size, items: items as any[] });
  } catch {
    collectionCache.delete(file);
  }
}

const now = () => new Date().toISOString();

// --- Bots ---

export function listBots(): Bot[] {
  return loadBots().sort((a, b) => a.name.localeCompare(b.name));
}

export function getBot(id: string): Bot | undefined {
  return loadBots().find((b) => b.id === id);
}

/** Portable projection of the bots: no machine-local fields. Never writes. */
export function listPortableBots(): Bot[] {
  return loadBots(false).sort((a, b) => a.name.localeCompare(b.name));
}

/** Optional global default model for this machine (models.local.json). */
export function setDefaultModel(model: string | undefined): void {
  const local = readModelsLocal();
  local.defaultModel = model || undefined;
  writeModelsLocal(local);
}

export function createBot(input: NewBot): Bot {
  const bots = loadBots(false);
  const ts = now();
  const bot: Bot = {
    id: randomUUID(),
    name: input.name,
    description: input.description ?? "",
    emoji: input.emoji ?? "🤖",
    instructions: input.instructions ?? "",
    agent: input.agent,
    setupInstructions: input.setupInstructions,
    permissionMode: input.permissionMode ?? "ask-permissions",
    allowedTools: input.allowedTools,
    disallowedTools: input.disallowedTools,
    skills: input.skills,
    temperature: input.temperature,
    tools: input.tools,
    agentSource: input.agentSource,
    createdAt: ts,
    updatedAt: ts,
  };
  bots.push(bot);
  writeBots(bots);
  const setupStatus = input.setupInstructions?.trim() ? "pending" : undefined;
  const local = readModelsLocal();
  local.bots[bot.id] = { ...localFields(input), setupStatus };
  writeModelsLocal(local);
  return {
    ...bot,
    ...(input.model !== undefined ? { model: input.model } : {}),
    ...(input.repoPath !== undefined ? { repoPath: input.repoPath } : {}),
    ...(setupStatus !== undefined ? { setupStatus } : {}),
  };
}

export function updateBot(id: string, patch: Partial<Bot>): Bot | undefined {
  const bots = loadBots(false);
  const idx = bots.findIndex((b) => b.id === id);
  if (idx === -1) return undefined;
  const current = getBot(id)!;
  const { id: _ignored, createdAt: _created, ...rest } = patch;
  const before: Bot = current;
  const merged: Bot = { ...before, ...rest, updatedAt: now() };

  // Setup state follows the instructions it exists for: gaining them arms a run,
  // losing them drops it, and rewriting them asks the machine to be prepared
  // again. An explicit status in the patch is the caller's own call and stands.
  const had = !!before.setupInstructions?.trim();
  const has = !!merged.setupInstructions?.trim();
  if (!has) {
    merged.setupStatus = undefined;
    merged.setupThreadId = undefined;
  } else if (rest.setupStatus === undefined) {
    if (!had || merged.setupInstructions !== before.setupInstructions) merged.setupStatus = "pending";
  }

  // Local fields go to models.local.json. A value the legacy record carried
  // inline in bots.json migrates here on first write; an explicit undefined in
  // the patch clears it.
  const local = readModelsLocal();
  const legacy = readCollection<Bot>(BOTS_FILE).find((b) => b.id === id) ?? ({} as Partial<Bot>);
  const entry: Partial<LocalBotFields> = {
    ...localFields(legacy),
    ...(local.bots[id] ?? {}),
  };
  for (const k of ["model", "repoPath", "setupStatus", "setupThreadId"] as const) {
    if (k in rest) {
      if ((rest as any)[k] === undefined) delete entry[k];
      else (entry as any)[k] = (rest as any)[k];
    }
  }
  for (const k of ["setupStatus", "setupThreadId"] as const) {
    if (merged[k] === undefined) delete entry[k];
    else (entry as any)[k] = merged[k];
  }
  if (Object.keys(entry).length) local.bots[id] = entry;
  else delete local.bots[id];
  writeModelsLocal(local);

  // bots.json keeps only the portable fields.
  const { model: _m, repoPath: _r, setupStatus: _s, setupThreadId: _t, ...portable } = merged;
  bots[idx] = portable as any as Bot;
  writeBots(bots);

  return merged;
}

/** Deletes the bot and every thread belonging to it. */
export function deleteBot(id: string): boolean {
  const bots = readCollection<Bot>(BOTS_FILE);
  const remaining = bots.filter((b) => b.id !== id);
  if (remaining.length === bots.length) return false;
  writeBots(remaining);
  const local = readModelsLocal();
  delete local.bots[id];
  writeModelsLocal(local);
  const threads = readCollection<Thread>(THREADS_FILE);
  writeCollection(THREADS_FILE, threads.filter((t) => t.botId !== id));
  return true;
}

// --- Setup ---

/**
 * True while this machine still owes the bot a setup run. A bot with no setup
 * instructions never owes one, so it is usable the moment it lands.
 */
export function botNeedsSetup(bot: Bot): boolean {
  return !!bot.setupInstructions?.trim() && bot.setupStatus !== "complete";
}

/**
 * The bot's setup thread, created on first ask. The thread is an ordinary
 * Claude Code conversation — only its kind and its opening prompt differ — so
 * the user can talk to it when the automatic run does not get all the way there.
 */
export function ensureSetupThread(botId: string, fallbackPath: string): Thread | undefined {
  const bot = getBot(botId);
  if (!bot || !bot.setupInstructions?.trim()) return undefined;

  const existing = bot.setupThreadId ? getThread(bot.setupThreadId) : undefined;
  if (existing) return existing;

  const thread = createThread(bot.id, bot.repoPath || fallbackPath, `Set up ${bot.name}`, "setup");
  updateBot(bot.id, { setupThreadId: thread.id, setupStatus: bot.setupStatus ?? "pending" });
  return thread;
}

export function setSetupStatus(botId: string, status: SetupStatus): Bot | undefined {
  const bot = getBot(botId);
  if (!bot || !bot.setupInstructions?.trim()) return bot;
  return updateBot(botId, { setupStatus: status });
}

// --- Threads ---

export function listThreads(botId?: string): Thread[] {
  const threads = readCollection<Thread>(THREADS_FILE);
  return threads
    .filter((t) => !botId || t.botId === botId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getThread(id: string): Thread | undefined {
  return readCollection<Thread>(THREADS_FILE).find((t) => t.id === id);
}

export function createThread(
  botId: string,
  repoPath: string,
  title?: string,
  kind: "chat" | "setup" = "chat",
  agent?: BotAgent,
): Thread {
  const threads = readCollection<Thread>(THREADS_FILE);
  const ts = now();
  const thread: Thread = {
    id: randomUUID(),
    botId,
    kind,
    ...(agent ? { agent } : {}),
    sdkSessionId: null,
    title: title ?? defaultTitle(repoPath),
    titleIsAuto: !title,
    repoPath,
    preview: "",
    messageCount: 0,
    createdAt: ts,
    updatedAt: ts,
  };
  threads.push(thread);
  writeCollection(THREADS_FILE, threads);
  return thread;
}

export function updateThread(id: string, patch: Partial<Thread>): Thread | undefined {
  const threads = readCollection<Thread>(THREADS_FILE);
  const idx = threads.findIndex((t) => t.id === id);
  if (idx === -1) return undefined;
  const { id: _ignored, botId: _bot, createdAt: _created, ...rest } = patch;
  threads[idx] = { ...threads[idx], ...rest, updatedAt: now() };
  // A title the caller set by hand is the user's, not ours to overwrite.
  if (rest.title !== undefined && rest.titleIsAuto === undefined) threads[idx].titleIsAuto = false;
  writeCollection(THREADS_FILE, threads);
  return threads[idx];
}

export function deleteThread(id: string): boolean {
  const threads = readCollection<Thread>(THREADS_FILE);
  const remaining = threads.filter((t) => t.id !== id);
  if (remaining.length === threads.length) return false;
  writeCollection(THREADS_FILE, remaining);
  return true;
}

/**
 * Binds a thread to the Claude Code session that backs it. Called once, when the
 * SDK reports its session id on the first turn; that id is the resume handle.
 */
export function bindSession(id: string, sdkSessionId: string): Thread | undefined {
  const thread = getThread(id);
  if (!thread) return thread;
  // A previous turn was aborted and the flag says its session is dead: allow
  // re-binding to the fresh session and clear the flag (GIT-CHAT-3).
  if (thread.replaceSessionOnNextTurn) {
    return updateThread(id, { sdkSessionId, replaceSessionOnNextTurn: false });
  }
  if (thread.sdkSessionId) return thread;
  return updateThread(id, { sdkSessionId });
}

/**
 * Records a turn on a thread, keeping the title and preview useful in the
 * thread list.
 */
export function touchThread(id: string, prompt: string): Thread | undefined {
  const thread = getThread(id);
  if (!thread) return undefined;
  const patch: Partial<Thread> = { messageCount: thread.messageCount + 1 };
  if (prompt) {
    patch.preview = prompt.slice(0, 140);
    // Conversations open with "hi" as often as not, so keep looking for a name
    // until a turn actually says what the thread is about.
    if (thread.titleIsAuto !== false) {
      const derived = titleFromPrompt(prompt);
      if (derived) { patch.title = derived; patch.titleIsAuto = false; }
    }
  }
  return updateThread(id, patch);
}

/** A thread with no turns yet is named after the folder it will run in. */
function defaultTitle(repoPath: string): string {
  const folder = basename(repoPath || "").trim();
  return folder ? `New thread in ${folder}` : "New thread";
}

/** Prompts that name nothing: greetings, acknowledgements, nudges. */
const LOW_SIGNAL = /^(?:hi|hey|hello|yo|sup|hiya|howdy|good (?:morning|afternoon|evening)|greetings|thanks|thank you|ty|ok|okay|k|kk|cool|nice|great|got it|sure|yes|yep|yeah|no|nope|nah|continue|carry on|go on|go ahead|proceed|next|more|again|do it|please do|test|testing|ping|\?+|.)[\s!.,?]*$/i;

/** Openers that carry no meaning in a list of thread names. */
const FILLER = /^(?:hey|hi|hello|ok|okay|so|now|please|pls|can you(?: please)?|could you(?: please)?|would you(?: please)?|i want you to|i need you to|i'd like you to|let's|lets|help me|i want to|i need to)\b[\s,:-]*/i;

/**
 * Names a thread after a prompt, or returns null when the prompt says too
 * little to name anything. The aim is a label that reads well in a list: one
 * short phrase, no markdown scaffolding, no mid-word cut.
 */
function titleFromPrompt(prompt: string): string | null {
  let text = prompt
    .replace(/```[\s\S]*?```/g, " ")           // fenced code says nothing useful
    .replace(/`([^`]*)`/g, "$1")               // keep inline code, drop the ticks
    .replace(/^\s*(?:[#>*\-+]+|\d+[.)])\s*/gm, "") // markdown bullets/headings
    .replace(/\s+/g, " ")
    .trim();

  if (LOW_SIGNAL.test(text)) return null;

  // Strip leading pleasantries ("hi, can you please ..."), then cut at the
  // first sentence end.
  for (let prev = ""; prev !== text; ) { prev = text; text = text.replace(FILLER, "").trim(); }
  const sentence = text.match(/^[^.!?\n]{8,}?(?=[.!?](?:\s|$))/);
  if (sentence) text = sentence[0].trim();
  text = text.replace(/[\s,;:.\-]+$/, "");
  // Two words or a handful of characters is a fragment, not a name.
  if (text.length < 12 || text.split(" ").length < 3) return null;

  const MAX = 52;
  if (text.length > MAX) {
    const cut = text.slice(0, MAX);
    const space = cut.lastIndexOf(" ");
    text = (space > 20 ? cut.slice(0, space) : cut).replace(/[\s,;:.\-]+$/, "") + "\u2026";
  }
  return text.charAt(0).toUpperCase() + text.slice(1);
}

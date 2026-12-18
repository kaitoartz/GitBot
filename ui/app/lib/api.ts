// HTTP adapter for the live GitBot server. The CLI serves this exported UI
// and the API from one origin, so requests stay relative to the current host.
const BASE = "";

export type AuthMe = {
  cloudMode: boolean;
  authenticated: boolean;
  user?: { login: string; id: number; avatarUrl?: string };
};

export type CloudProvider = {
  id: string;
  label?: string;
  baseURL?: string;
};

export type ProviderPreset = {
  id: string;
  label: string;
  baseURL?: string;
  env?: string;
};

export function getProviderCatalog() {
  return req<{ providers: ProviderPreset[] }>("/providers/catalog");
}

export function getProviders() {
  return req<{ providers: CloudProvider[] }>("/providers");
}

export function getCloudKeys() {
  return req<{ providers: string[] }>("/cloud/keys");
}

export function saveCloudKey(provider: string, key: string) {
  return req<{ ok: boolean; providers: string[] }>("/cloud/keys", {
    method: "POST",
    body: JSON.stringify({ keys: { [provider]: key } }),
  });
}

export function deleteCloudKeys() {
  return req<{ ok: boolean; providers: string[] }>("/cloud/keys", { method: "DELETE" });
}

export type GithubRepo = {
  fullName: string;
  name: string;
  owner: string;
  private: boolean;
  defaultBranch: string;
  updatedAt: string;
  cloned: boolean;
  localPath?: string;
};

export function getAuthMe() {
  return req<AuthMe>("/auth/me");
}

export function logoutAuth() {
  return req<{ ok: boolean }>("/auth/logout", { method: "POST" });
}

export function getGithubRepos(q?: string) {
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  const suffix = query.size ? `?${query.toString()}` : "";
  return req<{ repos: GithubRepo[] }>(`/github/repos${suffix}`);
}

export function openGithubRepo(fullName: string) {
  return req<{ path: string; name: string; fullName: string; action: "cloned" | "pulled" }>(
    "/github/repos/open",
    { method: "POST", body: JSON.stringify({ fullName }) },
  );
}

export type SessionPermissionMode = "ask-permissions" | "allow-all-edits" | "yolo";

export class ApiError extends Error {
  status: number;
  extra?: Record<string, unknown>;
  constructor(status: number, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
  });
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
  } & Record<string, unknown>;
  if (!res.ok || body.error) {
    const { error, ...extra } = body;
    throw new ApiError(
      res.status,
      error ?? `Request failed (${res.status})`,
      extra,
    );
  }
  return body as T;
}

export function getAgents() {
  return req<{ agents: string[] }>("/agents");
}

export function getBots() {
  return req<{ bots: import("./gitbot").Bot[] }>("/bots");
}

export function getThreads(botId: string) {
  return req<{ threads: import("./gitbot").ThreadFull[] }>(
    `/threads?botId=${encodeURIComponent(botId)}`,
  );
}

export function getMessages(threadId: string) {
  return req<{ messages: import("./gitbot").HistoryMsg[] }>(
    `/threads/${encodeURIComponent(threadId)}/messages`,
  );
}

/** Stage an OpenCode rewind. The next prompt commits it. */
export function postRevert(threadId: string, messageID: string) {
  return req<{ ok: boolean }>(`/threads/${encodeURIComponent(threadId)}/revert`, {
    method: "POST",
    body: JSON.stringify({ messageID }),
  });
}

/** Cancel a staged rewind before any prompt commits it. */
export function postUnrevert(threadId: string) {
  return req<{ ok: boolean }>(`/threads/${encodeURIComponent(threadId)}/unrevert`, {
    method: "POST",
  });
}

export function createThread(botId: string, repoPath?: string, agent?: string) {
  return req<{ thread: import("./gitbot").ThreadFull }>("/threads", {
    method: "POST",
    body: JSON.stringify({
      botId,
      ...(repoPath ? { repoPath } : {}),
      ...(agent ? { agent } : {}),
    }),
  });
}

export type BrowseResult = {
  path: string;
  parent: string | null;
  workspace: string;
  home: string;
  dirs: { name: string; path: string }[];
};

/** Subdirectories of `path` for the folder picker. Omit it to start at
 *  the server's directory. Mirrors GET /browse on the live server. */
export function browse(path?: string | null) {
  return req<BrowseResult>(
    path ? `/browse?path=${encodeURIComponent(path)}` : "/browse",
  );
}

/** What the chat's permission menu offers: the server's three session
 *  modes as-is, plus "plan" — yolo with the agent held to planning. */
export type ChatPermissionMode = SessionPermissionMode | "plan";

/** One attachment as `POST /chat` takes it. Text/code uses `path` (a mention);
 *  images and PDFs carry their bytes as a base64 data URL. */
export type ChatAttachment =
  | { kind: "path"; path: string }
  | { kind: "image"; name: string; mime: string; dataUrl: string };

/** Starts a turn. Returns the session id to stream + abort + approve on. */
export function postChat(
  threadId: string,
  prompt: string,
  permissionMode: ChatPermissionMode,
  attachments?: ChatAttachment[],
  variant?: string | null,
) {
  return req<{ sessionId: string }>("/chat", {
    method: "POST",
    body: JSON.stringify({
      threadId,
      prompt,
      permissionMode: permissionMode === "plan" ? "yolo" : permissionMode,
      mode: permissionMode === "plan" ? "plan" : "build",
      ...(attachments?.length ? { attachments } : {}),
      // Per-message reasoning level; null means "model default" and also
      // clears a level chosen for the previous message.
      variant: variant ?? null,
    }),
  });
}

export type DirEntry = {
  name: string;
  path: string;
  type: "file" | "directory";
  size: number | null;
};

/** Entries of one folder inside a repo, for the composer's path picker.
 *  Mirrors GET /dir; `path` defaults to the repo root. */
export function listDir(repoPath: string, path?: string) {
  const query = `repoPath=${encodeURIComponent(repoPath)}${
    path ? `&path=${encodeURIComponent(path)}` : ""
  }`;
  return req<{ entries: DirEntry[] }>(`/dir?${query}`);
}

/** Entries of any folder the gitbot process can read, including paths outside
 *  the repo. Mirrors GET /browse/files; `path` defaults to the workspace. */
export function browseEntries(path?: string) {
  return req<{ path: string; parent: string | null; entries: DirEntry[] }>(
    path ? `/browse/files?path=${encodeURIComponent(path)}` : "/browse/files",
  );
}

/** Fuzzy file search inside a repo for the composer's `@` picker. */
export function searchFiles(repoPath: string, q: string) {
  return req<{ files: { path: string; name: string }[] }>(
    `/files/search?repoPath=${encodeURIComponent(repoPath)}&q=${encodeURIComponent(q)}`,
  );
}

export type ModelCapabilities = {
  model: string;
  known: boolean;
  image?: boolean;
  pdf?: boolean;
  reasoning?: boolean;
  variants?: string[];
};

/** What the model accepts (clip gating). `known:false` = provider list not loaded. */
export function getModelCapabilities(model: string) {
  return req<ModelCapabilities>(
    `/models/capabilities?model=${encodeURIComponent(model)}`,
  );
}

export type CatalogModel = {
  id: string;
  /** Ready to store in a group: "provider/id". */
  ref: string;
  /** OpenCode's registry contains this id. Omitted when the registry is not loaded. */
  known?: boolean;
  /** Model declares image input. Omitted when capabilities are unknown. */
  image?: boolean;
  /** Model declares PDF input. Omitted when capabilities are unknown. */
  pdf?: boolean;
};

/** Live catalog straight from the provider (Magpie), not opencode.json. */
export function getModelCatalog(provider = "magpie", q?: string) {
  const qs = new URLSearchParams({ provider });
  if (q) qs.set("q", q);
  return req<{
    provider: string;
    models: CatalogModel[];
    count: number;
    source: "live" | "cache" | "unavailable";
    error?: string;
  }>(`/models/catalog?${qs.toString()}`);
}

export type GroupSource = {
  /** Provider id whose /v1/models feeds the group, e.g. "magpie". */
  provider: string;
  /** Keep only models from these gateway lanes (first path segment: auto, qwen…). */
  subProviders?: string[];
  /** Keep only catalog ids matching this regex (case-insensitive). */
  include?: string;
  /** Drop catalog ids matching this regex (case-insensitive). */
  exclude?: string;
  /** Keep only ids that look free (`:free` suffix or `free` in the path). */
  onlyFree?: boolean;
};

/** One gateway lane of the live catalog, with how many of its models are free. */
export type CatalogSubProvider = {
  id: string;
  total: number;
  free: number;
  sample: string[];
};

export type CatalogBreakdown = {
  provider: string;
  source: "live" | "cache" | "unavailable";
  total: number;
  free: number;
  subProviders: CatalogSubProvider[];
  error?: string;
};

export type ProfileGroupInput = {
  provider?: string;
  /** Omitted = every lane in the catalog. */
  subProviders?: string[];
  tiers?: ("free" | "all")[];
  include?: string;
  exclude?: string;
  namePrefix?: string;
};

export type RoutingGroup = {
  id: string;
  name: string;
  models: string[];
  onError?: "rotate" | "fail";
  dailyTokenBudgets?: Record<string, number>;
  matchers?: Record<string, string>;
  shortRetryMinutes?: number;
  /** When set, models[] is auto-populated from the provider's live catalog. */
  source?: GroupSource;
  /** Result of the last auto-refresh. Read-only. */
  sourceStatus?: {
    at: string;
    count: number;
    error?: string;
    /** Catalog ids dropped because OpenCode's registry does not know them. */
    skipped?: number;
    /** A few of those ids. */
    unknown?: string[];
  };
  createdAt?: string;
  updatedAt?: string;
  /** Only on GET /routing-groups: tokens spent today per model. */
  spentToday?: Record<string, number>;
  /** Only on GET: saved entries OpenCode's registry does not know (dead ids). */
  notInOpenCode?: { provider: string; models: string[] }[];
};

export type RoutingGroupInput = {
  name: string;
  models?: string[];
  onError?: "rotate" | "fail";
  dailyTokenBudgets?: Record<string, number>;
  /** Set to make the group dynamic; null clears it (back to static). */
  source?: GroupSource | null;
};

export function getRoutingGroups() {
  return req<{ groups: RoutingGroup[] }>("/routing-groups");
}

/** Live catalog split by gateway lane (auto, alibabacloud, qwen, …) + free counts. */
export function getCatalogSubProviders(provider = "magpie") {
  const qs = new URLSearchParams({ provider });
  return req<CatalogBreakdown>(`/models/catalog/subproviders?${qs.toString()}`);
}

/** Creates one dynamic group per lane × tier, reusing existing profiles. */
export function createProfileGroups(body: ProfileGroupInput) {
  return req<{
    provider: string;
    groups: RoutingGroup[];
    created: number;
    updated: number;
    skipped: { subProvider: string; tier: string; reason: string }[];
  }>("/routing-groups/profiles", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function createRoutingGroup(body: RoutingGroupInput) {
  return req<{ group: RoutingGroup }>("/routing-groups", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchRoutingGroup(id: string, body: Partial<RoutingGroupInput>) {
  return req<{ group: RoutingGroup }>(
    `/routing-groups/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(body) },
  );
}

export function deleteRoutingGroup(id: string) {
  return req<{ deleted: boolean }>(
    `/routing-groups/${encodeURIComponent(id)}`,
    { method: "DELETE" },
  );
}

export function resetRoutingGroup(id: string) {
  return req<{ ok: boolean; group: string; models: number; threads: number }>(
    `/routing-groups/${encodeURIComponent(id)}/reset`,
    { method: "POST" },
  );
}

export function refreshRoutingGroup(id: string) {
  return req<{ group: RoutingGroup; refreshed: boolean; count: number; reason?: string }>(
    `/routing-groups/${encodeURIComponent(id)}/refresh`,
    { method: "POST" },
  );
}

export function patchPermissionMode(sessionId: string, permissionMode: SessionPermissionMode) {
  return req<{ sessionId: string; permissionMode: SessionPermissionMode }>(
    `/sessions/${encodeURIComponent(sessionId)}`,
    { method: "PATCH", body: JSON.stringify({ permissionMode }) },
  );
}

export function getSessionConfig(sessionId: string) {
  return req<{ permissionMode: SessionPermissionMode; mode?: string | null }>(
    `/sessions/${encodeURIComponent(sessionId)}/config`,
  );
}

export function postPermission(
  sessionId: string,
  toolUseID: string,
  approved: boolean,
) {
  return req<{ ok: boolean }>(
    `/sessions/${encodeURIComponent(sessionId)}/permission`,
    { method: "POST", body: JSON.stringify({ toolUseID, approved }) },
  );
}

export function postAbort(sessionId: string) {
  return req<{ ok: boolean }>(
    `/sessions/${encodeURIComponent(sessionId)}/abort`,
    { method: "POST" },
  );
}

export type BotInput = {
  name: string;
  emoji?: string;
  description?: string;
  agent?: string;
  instructions?: string;
  setupInstructions?: string;
  repoPath?: string;
  /** "provider/model", a "group:<id>" routing reference, or null for the
   * agent's default (an explicit clear on PATCH, unlike undefined). */
  model?: string | null;
  permissionMode?: string;
  allowedTools?: string[];
  disallowedTools?: string[];
  /** Skill ids (`<source>:<name>`) the bot may use. Empty clears them. */
  skills?: string[];
  /** Sampling temperature, applied by OpenCode. Null clears it. */
  temperature?: number | null;
  /** Tool switches in OpenCode's shape, e.g. `{ write: false }`. */
  tools?: Record<string, boolean> | null;
};

export function createBot(body: BotInput) {
  return req<{ bot: import("./gitbot").Bot; setupThread?: unknown }>("/bots", {
    method: "POST",
    body: JSON.stringify(body),
  });
}

export function patchBot(id: string, body: BotInput) {
  return req<{ bot: import("./gitbot").Bot; setupThread?: unknown }>(
    `/bots/${encodeURIComponent(id)}`,
    { method: "PATCH", body: JSON.stringify(body) },
  );
}

export function deleteBot(id: string) {
  return req<{ deleted: boolean }>(`/bots/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

/** One skill on disk, as the bot form lists it. The body is never sent: the
 *  agent reads the SKILL.md itself when a task matches. */
export type SkillEntry = {
  id: string;
  name: string;
  description: string;
  path: string;
  source: string;
  /** Where Magpie installed it from ("owner/repo"), when it knows. */
  origin?: string;
};

/** One folder that was searched for skills, and how many it holds. */
export type SkillRoot = {
  path: string;
  source: string;
  count: number;
  exists: boolean;
};

/**
 * The skills available for a folder (and this machine). With no `repoPath` the
 * server answers for the folder it was started in — the workspace — which is
 * where a project's own skills (an OpenAgentic module, a repo's `.agents`) live.
 * Nothing is cached across calls: Magpie installs a skill and the next call
 * already lists it.
 */
export function getSkills(repoPath?: string) {
  const qs = repoPath ? `?repoPath=${encodeURIComponent(repoPath)}` : "";
  return req<{
    skills: SkillEntry[];
    repoPath: string;
    fromWorkspace: boolean;
    roots: SkillRoot[];
  }>(`/skills${qs}`);
}

/** An agent definition ready to import as a bot: a workspace's project agent
 *  (OpenAgentic) or one of the machine's OpenCode agents. */
export type AgentDefinition = {
  name: string;
  description: string;
  model?: string;
  temperature?: number;
  /** OpenCode's switch map: `{ write: false }`. */
  tools?: Record<string, boolean>;
  /** Claude's allow-list: `["Read", "Grep"]`. */
  allowedTools?: string[];
  path: string;
  instructionLines: number;
  /** openagentic | repo | repo-claude | opencode | agents. */
  source: string;
};

/** Definitions reachable from a folder. With no `repoPath`, the workspace the
 *  server runs in — that is where a project's own agents live. */
export function getAgentDefinitions(repoPath?: string) {
  const qs = repoPath ? `?repoPath=${encodeURIComponent(repoPath)}` : "";
  return req<{ agents: AgentDefinition[]; repoPath: string; fromWorkspace: boolean }>(
    `/agents/definitions${qs}`,
  );
}

/** Turns an agent definition into a bot: instructions, description,
 *  temperature and tool switches travel together. Re-importing updates the bot
 *  it made the first time. */
export function importAgent(name: string, repoPath?: string) {
  return req<{
    bot: import("./gitbot").Bot;
    setupThread?: unknown;
    imported: {
      name: string;
      created: boolean;
      description: string;
      temperature?: number;
      tools?: Record<string, boolean>;
      allowedTools?: string[];
      model?: string;
      path: string;
      source: string;
    };
  }>("/bots/import-agent", {
    method: "POST",
    body: JSON.stringify({ name, ...(repoPath ? { repoPath } : {}) }),
  });
}

export function patchThread(id: string, body: Record<string, unknown>) {
  return req<{ thread: unknown }>(`/threads/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(body),
  });
}

export function deleteThread(id: string) {
  return req<{ deleted: boolean }>(`/threads/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function botSetupAction(id: string, action: "complete" | "reset" | "fail") {
  return req<{ bot: import("./gitbot").Bot; setupThread?: unknown }>(
    `/bots/${encodeURIComponent(id)}/setup`,
    { method: "POST", body: JSON.stringify({ action }) },
  );
}

/** Transcript of any OpenCode session, including a subagent's child session. */
export function getSessionHistory(sessionId: string, repoPath?: string) {
  const qs = new URLSearchParams({ agent: "opencode", ...(repoPath ? { repoPath } : {}) });
  return req<{ messages: import("./gitbot").HistoryMsg[] }>(
    `/sessions/${encodeURIComponent(sessionId)}/history?${qs.toString()}`,
  );
}

export function getSessionStatus(sessionId: string) {  return req<{
    streaming: boolean;
    sdkSessionId: string | null;
    /** Epoch ms of the running turn's start, so a reattached chat keeps its
     *  elapsed timer honest. Null when not streaming. */
    turnStartedAt: number | null;
  }>(
    `/sessions/${encodeURIComponent(sessionId)}/status`,
  );
}

/** Working-tree diff (git diff HEAD + untracked as synthetic new-file diffs)
 *  for a repo, as unified diff text. */
export function getDiffs(repoPath?: string) {
  const qs = new URLSearchParams();
  if (repoPath) qs.set("repoPath", repoPath);
  const suffix = qs.toString() ? `?${qs.toString()}` : "";
  return req<{ diff: string }>(`/diffs${suffix}`);
}

export function getPendingPermissions(sessionId: string) {
  return req<{ pending: string[] }>(
    `/sessions/${encodeURIComponent(sessionId)}/permissions`,
  );
}

/** One bot with a turn in flight right now. */
export type BotRun = {
  botId: string;
  threadId: string | null;
  gitbotId: string;
  /** The sentence the turn is doing ("Thinking…", "Running Bash…"), or null. */
  activity: string | null;
  /** Set while the provider keeps failing the request and OpenCode retries it. */
  retry: { attempt: number; message: string } | null;
  startedAt: number | null;
};

/**
 * Which bots are working, and at what. The chat only knows the bot whose
 * thread is open, so the rail reads this to show the others honestly.
 */
export function getRuns() {
  return req<{ runs: BotRun[] }>("/runs");
}

export function streamUrl(sessionId: string) {
  return `${BASE}/events?sessionId=${encodeURIComponent(sessionId)}`;
}

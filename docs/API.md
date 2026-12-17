# gitbot HTTP API

The bot hub UI talks to the gitbot server over a plain REST + Server-Sent Events (SSE) API. You can use the same API to build your own client.

- **Base URL:** wherever `gitbot start` is listening, e.g. `http://localhost:3000`.
- **Format:** JSON in, JSON out, unless noted. Errors are `{ "error": "<message>" }` with a 4xx/5xx status; some carry extra fields (noted below).
- **Auth:** none in local mode. When cloud mode is enabled (`GITBOT_CLOUD_MODE=1` or a non-empty `GITHUB_CLIENT_ID`), every API route except `/health` and `/auth/*` needs a signed `gitbot_session` cookie; see [Cloud](#cloud). See [Security](../README.md#security) before exposing the port to anything but a trusted network.
- **CORS:** every origin is allowed for `GET`, `POST` and `PATCH`. `DELETE` is not in the allowed methods, so browser clients on another origin cannot delete; same-origin clients (the bundled UI) and non-browser clients can.

Contents: [Workspace](#workspace) · [Bots](#bots) · [Threads](#threads) · [Chat](#chat) · [Cloud](#cloud) · [Sessions](#sessions) · [Event streams](#event-streams)

---

## Workspace

The workspace is the directory `gitbot start` was run in. Repos are its subdirectories.

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | `{ status: "ok", cwd, serverVersion, clientVersionRange }` |
| `GET` | `/agents` | `{ agents: string[] }` — the agents installed on this machine, in order of preference. Values: `claude-code`, `opencode`, `codex` |
| `GET` | `/repos` | Subdirectories of the workspace as `{ name, path, isGit }[]` |
| `GET` | `/repos/details?repoPath=<path>` | `{ branch, lastCommit, dominantLanguage }`. `lastCommit` has the message, hash and timestamp; `dominantLanguage` is the most common file extension from `git ls-files`, so it respects `.gitignore` |
| `POST` | `/repos/clone` | Clone a git repo into the workspace. Body: `{ url }`. Returns `{ path, name }` |
| `POST` | `/folders` | Create an empty folder in the workspace. Body: `{ name }`. Returns `{ path, name }` |
| `GET` | `/browse?path=<dir>` | Folder picker. Returns `{ path, parent, workspace, home, dirs: { name, path }[] }`. `parent` is `null` at the filesystem root. Without `path` it starts at the workspace. Not confined to the workspace: it lists folders anywhere the gitbot process can read |
| `GET` | `/dir?repoPath=<path>&path=<subpath>` | Directory entries inside a repo. The path is validated to stay inside `repoPath` |
| `GET` | `/browse/files?path=<dir>` | Files and folders anywhere the gitbot process can read, for attaching paths outside the repo. Returns `{ path, parent, entries }` with the same entry shape as `/dir`, capped at 500 entries. Without `path` it starts at the workspace |
| `GET` | `/files/search?repoPath=<path>&q=<query>` | Fuzzy file search inside a repo (OpenCode's `/find/file`), for the composer's `@` picker. Returns `{ files: { path, name }[] }`, `path` repo-relative, at most 20. Queries shorter than 2 chars and server errors answer `{ files: [] }` |
| `GET` | `/models/capabilities?model=<provider/model>` | What the model accepts: `{ model, known, image, pdf, reasoning, variants, limit }`. `known: false` means the provider list has not loaded yet |
| `GET` | `/file?repoPath=<path>&path=<filePath>` | Read a file. Validated to stay inside `repoPath`. 5 MB max |
| `GET` | `/diffs?repoPath=<path>` | `{ diff }` — the output of `git diff HEAD` |

## Bots

A bot is a named, reusable agent preset.

| Method | Path | Description |
|---|---|---|
| `GET` | `/bots` | `{ bots: Bot[] }` |
| `POST` | `/bots` | Create a bot. Returns `{ bot, setupThread? }` |
| `GET` | `/bots/:id` | `{ bot }` |
| `PATCH` | `/bots/:id` | Update any bot field. Returns `{ bot, setupThread? }` |
| `DELETE` | `/bots/:id` | Delete a bot and its threads |
| `POST` | `/bots/:id/setup` | Set this machine's setup state. Body: `{ action: "complete" \| "reset" \| "fail" }` |
| `POST` | `/bots/import-agent` | Build a bot from an agent definition. Body: `{ name, repoPath?, agent? }`. Searches the workspace first (`<repo>/.agents/modules/openagentic/agents/<team>/*.md`, `<repo>/.agents/agents`, `<repo>/.claude/agents`) then the machine (`~/.config/opencode/agent`, `~/.agents/agents`) and takes `instructions` (body), `description`, `temperature`, `tools` and `allowedTools`. A Claude-style `tools: Read, Glob, Grep` becomes `allowedTools`; a `model` that is not `provider/model` (e.g. `sonnet`) is dropped. Matches an existing bot by `agentSource` then by name and updates it, so importing twice never makes a twin; a bot's `model` (e.g. a routing group) is kept on update and only a new bot takes the agent's model. Returns `{ bot, setupThread?, imported: { name, created, description, temperature, tools, allowedTools, model, path, source } }`. `404` lists the `available` names |
| `GET` | `/agents/definitions?repoPath=<path>` | `{ agents: [{ name, description, model?, temperature?, tools?, allowedTools?, path, instructionLines, source }], repoPath, fromWorkspace }` — the definitions reachable from a folder, without their bodies. Backs the import picker. No `repoPath` means the folder the server was started in |
| `GET` | `/skills?repoPath=<path>` | `{ skills: [{ id, name, description, path, source, origin? }], repoPath, fromWorkspace, roots: [{ path, source, count, exists }] }` — the skills index for one folder. Scans, in priority order: `<repo>/.agents/skills`, `<repo>/.agents/modules/openagentic/skills` (plus its `SKILLS_MANIFEST.json`), `<repo>/.claude/skills`, **`~/.config/magpie/library/skills`**, `~/.agents/skills`, `~/.claude/skills`, `~/.config/opencode/skill`. Deduped by name, nearest root wins, so Magpie's library beats the copies it wrote into each agent. No `repoPath` means the folder the server was started in — that is how a project's own skills (an OpenAgentic module) show up without typing a path. Nothing is cached across calls: a skill installed in Magpie is listed by the next request. Never returns a SKILL.md body; `origin` is where Magpie installed it from |
| `GET` | `/routing-groups` | `{ groups: RoutingGroup[] }`, each with `spentToday` per model |
| `POST` | `/routing-groups` | Create a group. Static: `{ name, models, onError?, dailyTokenBudgets?, matchers?, shortRetryMinutes? }`. Dynamic: `{ name, source: { provider, subProviders?, include?, exclude?, onlyFree? }, onError?, ... }` — the server pulls `models` from the provider's live `/v1/models` so the saved ids are always valid |
| `POST` | `/routing-groups/profiles` | Curated bulk create: `{ provider?, subProviders?, tiers?: ("free"\|"all")[], include?, exclude?, namePrefix? }`. Makes one dynamic group per gateway lane × tier (e.g. `Magpie auto · free`, `Magpie qwen · all`). Omitted `subProviders` = every lane in the catalog; `exclude` defaults to `pre-mock` (pass `""` to keep mocks). Same name + lane + tier is re-synced, never duplicated. Returns `{ groups, created, updated, skipped: [{ subProvider, tier, reason }] }` |
| `GET` | `/routing-groups/:id` | `{ group }` with `spentToday` |
| `PATCH` | `/routing-groups/:id` | Update any group field. `source` re-pulls `models` from the catalog (or `source: null` switches back to static, keeping the current snapshot); `models` checks newly added ids against the live catalog (existing entries stay editable if the gateway retires them) |
| `DELETE` | `/routing-groups/:id` | Delete a group. `409` with `bots` when a bot still uses it |
| `POST` | `/routing-groups/:id/reset` | Forget today's ledger for the group and send its threads back to the first model. `{ ok, group, models, threads }` |
| `POST` | `/routing-groups/:id/refresh` | Repopulate a dynamic group's `models` from its provider's live catalog. `{ group, refreshed, count }`; static groups answer `refreshed: false, reason: "not_dynamic"`; a transient gateway outage keeps the last snapshot and returns `502` with the error |
| `GET` | `/models/catalog?provider=magpie&q=` | Live model list from the provider's own `/v1/models`, not `opencode.json` |
| `GET` | `/models/catalog/subproviders?provider=magpie` | The live catalog split by gateway lane: `{ provider, source, total, free, subProviders: [{ id, total, free, sample[] }] }`. Backs the lane chips and the profiles picker |

A bot joins a routing group by setting `model` to `group:<id>` instead of `provider/model`. The group rotates on quota, daily limit, provider failures (405/408/5xx) and unknown models (404). See [ROUTING-PLAN.md](ROUTING-PLAN.md).

**RoutingGroup fields**

| Field | Type | Notes |
|---|---|---|
| `id` | string | UUID, or a stable id when written by hand |
| `name` | string | Required |
| `models` | string[] | Ordered failover list of `provider/model`. Source of truth when static; a snapshot when `source` is set |
| `onError` | `rotate` \| `fail` | Default `rotate` |
| `dailyTokenBudgets` | `{ [provider/model]: number }` | Optional proactive limit per UTC day |
| `matchers` | `{ [provider]: regex }` | Optional extra quota-error regexes |
| `shortRetryMinutes` | number | Optional in-place wait for short `retry-after` |
| `source` | `{ provider, subProviders?, include?, exclude?, onlyFree? }` | When set, the group is dynamic: `models` is auto-populated from the provider's live `/v1/models` on create, on refresh, and at server startup. `subProviders` keeps only ids whose first path segment matches (`auto`, `alibabacloud`, `qwen`, …); `include`/`exclude` are case-insensitive regexes; `onlyFree` keeps ids that look free. A bad regex is ignored, never blocks saving |
| `sourceStatus` | `{ at, count, error? }` | Read-only result of the last auto-refresh |
| `createdAt`, `updatedAt` | ISO string | Timestamps |

A dynamic group keeps its last snapshot if the gateway is unreachable, so a transient outage never empties the group mid-turn. The server re-syncs dynamic groups at startup and on a timer (default 10 min, `GITBOT_DYNAMIC_REFRESH_MS=0` disables the timer; the startup refresh always runs). Manual re-sync: `POST /routing-groups/:id/refresh`.

**Bot fields**

| Field | Type | Notes |
|---|---|---|
| `name` | string | Required |
| `description`, `emoji` | string | Shown in the hub |
| `agent` | `claude-code` \| `opencode` \| `codex` | Which agent runs the bot. Default `claude-code`. Any other value is a `400` |
| `instructions` | string | The bot's job. Sent to the agent on top of its own system prompt |
| `setupInstructions` | string | What the bot needs from a machine. Blank means no setup run. See [setup](../README.md#bots-set-themselves-up) |
| `model` | string | Optional. OpenCode needs `provider/model` — run `opencode models` for the values that install accepts |
| `repoPath` | string | Default folder for new threads |
| `permissionMode` | `ask-permissions` \| `auto-approve` \| `plan` | Default `ask-permissions` |
| `allowedTools` | string[] | The only tools the bot may use. Blank means all. Not applied to setup runs. Not supported on Codex |
| `disallowedTools` | string[] | Tools the bot may never use. Not supported on Codex |
| `skills` | string[] | Skill ids (`<source>:<name>`) from `GET /skills`. Only the index (name, description, path) is injected into the system prompt; the agent reads the SKILL.md when a task matches. A skill that moved is shown as unavailable, never fatal |
| `temperature` | number | 0–2. Carried over from an agent definition. OpenCode only: it is applied through an agent file written to `~/.config/opencode/agent/gitbot-<botId>.md`, which OpenCode reads at **start-up** — until it restarts, turns run at the model default and the server logs one warning |
| `tools` | `{ [tool]: boolean }` | Tool switches in OpenCode's shape (`{ write: false, edit: false }`). Merged into the per-message tool map, so they hold whether or not the model cooperates. Note that `write`/`edit` off does **not** close a shell: `bash` is its own switch |
| `agentSource` | string | The definition this bot was imported from (`oa-qa`). Read-only in practice; used to re-import onto the same bot |

Read-only fields the server maintains: `id`, `setupStatus` (`pending` \| `complete` \| `failed`), `setupThreadId`, `createdAt`, `updatedAt`.

## Threads

A thread is one conversation between a bot and a folder.

| Method | Path | Description |
|---|---|---|
| `GET` | `/threads?botId=<id>` | `{ threads: Thread[] }`, optionally for one bot |
| `POST` | `/threads` | Open a thread. Body: `{ botId, repoPath?, title? }`. Returns `{ thread }`. `409` with `{ setupRequired: true, setupThreadId }` if the bot has not set up this machine yet |
| `GET` | `/threads/:id` | `{ thread }` |
| `PATCH` | `/threads/:id` | Update a thread, e.g. `{ title }` |
| `DELETE` | `/threads/:id` | Delete the thread. The agent's own transcript stays on disk |
| `GET` | `/threads/:id/messages` | `{ messages, state }` - history read from the transcript of the agent the thread runs on. OpenCode messages carry the agent's `id`. `state` is `not_started` (no turn ever ran here), `running` (with `turnStartedAt` and `pendingPermissions` when it is blocked on an approval) or `idle`; poll it instead of treating an empty `messages` array as "still thinking" |
| `POST` | `/threads/:id/revert` | Stage an OpenCode rewind to a user message. Body: `{ messageID, partID? }`. The target and everything after it disappear when the next prompt is sent |
| `POST` | `/threads/:id/unrevert` | Cancel a staged rewind before the next prompt commits it |
| `GET` | `/threads/:id/usage` | [Usage](#usage) report for OpenCode threads, `null` otherwise |

A thread records `agent` and `sdkSessionId` on its first turn and keeps them: a session id only means something to the agent that issued it. Other fields: `kind` (`chat` \| `setup`), `title`, `repoPath`, `preview`, `messageCount`, `createdAt`, `updatedAt`.

Messages are `{ id?, role: "user" | "assistant", content: Block[] }`, where a block is `{ type: "text", text }`, `{ type: "tool_use", tool_name, tool_input }`, `{ type: "image_url", url, name?, mime? }` or `{ type: "file", url, name?, mime? }` (PDFs and other file parts). `url` is a data URL when the agent stored the bytes. `id` is the OpenCode message id; use it as `messageID` in `POST /threads/:id/revert`. Rewind is OpenCode-only and works on user messages.

## Chat

| Method | Path | Description |
|---|---|---|
| `POST` | `/chat` | Start a turn. Returns `{ sessionId }` immediately; the reply arrives on [`/events`](#event-streams) |

Two body forms:

- **Thread turn** (what the hub uses): `{ threadId, prompt, permissionMode? }`. The thread supplies the folder, the agent, the resume handle and the bot's preset.
- **Bare session:** `{ repoPath, agent, prompt, sessionId?, model?, permissionMode? }`. Pass `sessionId` to continue an earlier session.

Both accept `attachments`. Session `permissionMode` values are `ask-permissions`, `allow-all-edits` and `yolo`.

**Reasoning variant (OpenCode):** both forms accept `variant: string | null` — one of the model's declared `variants` (`low`, `high`, `max`, …) from `/models/capabilities`. It applies to that message only; omitting it or sending `null` uses the model default (it does not inherit the previous message's level). An unknown value is rejected with `400` and the list of valid variants. The variant is sent to OpenCode only when the model declares it. Subagents spawned by a `task` inherit the parent's variant.

**Attachments** describe files that ride with the message. Two shapes:

```json
{ "kind": "path", "path": "src/usage.ts" }
{ "kind": "image", "name": "shot.png", "mime": "image/png", "dataUrl": "data:image/png;base64,..." }
```

- `kind: "path"` is a text/code reference. The server validates it lives inside
  the thread's `repoPath` and appends `@<relative/path>` to the prompt; OpenCode
  resolves the mention itself. No bytes enter the prompt.
- `kind: "image"` sends a real `FilePartInput`. `dataUrl` may be replaced by a
  `path` inside `repoPath`; the server reads the file. Only `image/*` and
  `application/pdf` are accepted, up to 10 MB each. The turn is rejected before
  it starts when the model declares that input unsupported.
- Legacy `{ url }` is still accepted for images.

The `user_prompt` event carries only metadata (`kind`, `name`, `mime`, `size`,
and `path` for mentions), never the data URL. The visible history comes back
from the agent transcript.

Errors: `400` with `{ agentUnavailable: "<agent>" }` when the bot's agent is not installed; `409` with `{ setupRequired: true }` when the bot still needs setup; `409` when that session is already running.

## Marketplace

The Discover page reads from a separate service, the gitbot marketplace API, which indexes the
[gitbot-hq/Library](https://github.com/gitbot-hq/Library) repo. gitbot proxies its public routes so
the UI stays on one origin:

| Method | Path | Forwarded to |
|---|---|---|
| GET | `/marketplace/v1/bots` | `GET /v1/bots` — cards; query `q`, `category`, `agent`, `verified`, `featured`, `sort`, `limit`, `offset` |
| GET | `/marketplace/v1/bots/:slug` | `GET /v1/bots/:slug` — full detail incl. `instructions`, `setupInstructions`, `shareCode` |
| GET | `/marketplace/v1/categories` | `GET /v1/categories` |
| GET | `/marketplace/v1/index` | `GET /v1/index` — when the library was last indexed |
| POST | `/marketplace/v1/bots/:slug/installs` | `POST /v1/bots/:slug/installs` — anonymous install counter |

Anything else under `/marketplace/` is 404. Errors from this service are shaped
`{ "error": { "code", "message" } }`; when it cannot be reached gitbot answers
`502 MARKETPLACE_UNAVAILABLE`. The upstream is `GITBOT_MARKETPLACE_API`.

## Cloud

Cloud mode (GitHub OAuth login + GitHub repo selector) is optional and lives in `src/cloud-auth.ts`. It is off by default; with it off, gitbot behaves as a local server with no login screen and no auth changes.

### Enabling it

Cloud mode is on when `GITBOT_CLOUD_MODE=1` **or** `GITHUB_CLIENT_ID` is not empty. `readCloudConfig()` reads these variables from the environment:

| Variable | Effect |
|---|---|
| `GITBOT_CLOUD_MODE` | `1` turns cloud mode on even without a GitHub client id. Any other value does not |
| `GITHUB_CLIENT_ID` | GitHub OAuth App client id. Non-empty also turns cloud mode on |
| `GITHUB_CLIENT_SECRET` | GitHub OAuth App client secret, used for the token exchange. If missing, `/auth/github` answers `503` and the callback redirects with `?auth_error=config` |
| `GITBOT_AUTH_SECRET` | HMAC-SHA256 key for the session cookie and the OAuth `state`. If missing, nothing validates: `/auth/github` answers `503` and existing cookies are refused with `401` |
| `GITBOT_ALLOWED_USERS` | Comma-separated GitHub logins allowed to sign in; trimmed and matched case-insensitively. Empty means nobody is allowed |
| `GITBOT_PUBLIC_URL` | Public base URL, trailing slashes stripped. The OAuth `redirect_uri` is `<publicUrl>/auth/github/callback`. When empty it falls back to `http://<Host header>` |
| `GITBOT_COOKIE_SECURE` | `1` always sets `Secure` on cookies, `0` never, unset/other = automatic: `Secure` when the first `X-Forwarded-Proto` value is `https` |
| `GITBOT_GITHUB_OAUTH_URL` | OAuth host, default `https://github.com` |
| `GITBOT_GITHUB_API_URL` | GitHub API base, default `https://api.github.com` |
| `GITBOT_REPOS_DIR` | Root folder for cloned repos. Default: the server's working directory |

Sessions are kept in server memory (single process, 7-day TTL). Restarting gitbot logs everyone out. The GitHub access token stays in memory on the server and is never returned in a JSON response or a log line.

### Gate

`enforceCloudAuth()` runs at the top of `handleRequest()`, before CORS and every route handler.

- **Local mode** (cloud mode off): the gate is a no-op. Nothing about local auth changes.
- **Cloud mode:** `/health` and every path starting with `/auth/` are public. Every other API route requires a valid `gitbot_session` cookie: HMAC matches `GITBOT_AUTH_SECRET`, the session exists in server memory, has not expired, and its login is still in `GITBOT_ALLOWED_USERS`. The static UI files are served before the gate, so the login page and app shell still load.

Refusals are JSON `{ "error": "<message>" }`:

| Status | Error | When |
|---|---|---|
| `401` | `Authentication required` | No `gitbot_session` cookie |
| `401` | `Authentication not configured` | Cloud mode is on but `GITBOT_AUTH_SECRET` is empty |
| `401` | `Invalid session` | Malformed cookie or bad HMAC signature |
| `401` | `Session not found` | Signed cookie whose session is not in memory (e.g. after a restart) |
| `401` | `Session expired` | Session passed its 7-day TTL |
| `403` | `Forbidden` | Valid session, but the login is no longer in `GITBOT_ALLOWED_USERS` |

### Auth and GitHub repo routes

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/auth/me` | public | In local mode: `{ cloudMode: false, authenticated: true }`. In cloud mode always `200`: `{ cloudMode: true, authenticated: false }` when there is no valid session (plus `forbidden: true` when the refusal was `403`), or `{ cloudMode: true, authenticated: true, user: { login, id, avatarUrl } }` |
| `GET` | `/auth/github` | public | Starts OAuth: `302` to `<GITBOT_GITHUB_OAUTH_URL>/login/oauth/authorize` with `scope=read:user repo`, sets the `gitbot_oauth_state` cookie (10 min). `503` `GitHub OAuth is not configured` if client id, client secret or auth secret is missing. In local mode the path does not exist (`404`) |
| `GET` | `/auth/github/callback` | public | Validates `state` against the cookie and its HMAC, exchanges `code` for a token, reads GitHub `/user`, checks the allowlist, stores the session, sets the `gitbot_session` cookie (7 days) and redirects `302` to `/`. Any failure redirects `302` to `/?auth_error=<code>` with `state`, `config`, `token`, `user`, `forbidden` or `github` |
| `POST` | `/auth/logout` | public | Deletes the session named by the cookie if present, clears `gitbot_session`, returns `{ ok: true }` |
| `GET` | `/github/repos?q=<text>` | session | Lists the signed-in user's repos from GitHub (`GET /user/repos?per_page=100&sort=updated`), mapped to `{ fullName, name, owner, private, defaultBranch, updatedAt, cloned, localPath? }`. `q` filters case-insensitively on `fullName`. `cloned` is true when `<repos root>/<owner>/<name>` exists; `localPath` (absolute) is included when `owner` and `name` are present. `502` `Failed to list GitHub repositories` if GitHub fails |
| `POST` | `/github/repos/open` | session | Body `{ fullName: "owner/repo" }`. Verifies access with GitHub, then clones to `<repos root>/<owner>/<repo>` or, if that folder already has `.git`, runs `git pull --ff-only`. Returns `{ path, name, fullName, action }` where `action` is `"cloned"` or `"pulled"` |

In local mode only `GET /auth/me` is handled; the other `/auth/*` and `/github/repos*` paths fall through to `404`.

Both auth cookies are `HttpOnly; Path=/; SameSite=Lax`, plus `Secure` per `GITBOT_COOKIE_SECURE`. The session cookie value is `<random sid>.<HMAC-SHA256(sid, GITBOT_AUTH_SECRET)>`.

`/github/repos/open` details:

- `fullName` must match `^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$` (max 200 chars) and neither segment may be `.` or contain `..`; otherwise `400` `fullName must be owner/repo`.
- The resolved path must stay inside the repos root, otherwise `400` `Invalid repository path`.
- GitHub's canonical `full_name` from the access check wins over the casing sent by the client.
- `403` or `404` from GitHub becomes `404` `Repository not accessible`; any other non-200 becomes `502` `Failed to verify repository access`.
- Git runs without a shell (`execFile`). The token is passed through `GIT_CONFIG_COUNT`/`GIT_CONFIG_KEY_*`/`GIT_CONFIG_VALUE_*` environment headers, so it never lands in argv, `.git/config` or logs. A git failure returns `500` `Git cloned failed` or `Git pulled failed`.

## Sessions

A session is one running (or finished) agent conversation, held in the server's memory.

| Method | Path | Description |
|---|---|---|
| `GET` | `/sessions?agent=<agent>&repoPath=<path>` | `{ sessions }` — past sessions for a folder, read from the agent's own store |
| `GET` | `/sessions/:id/history?agent=<agent>&repoPath=<path>` | `{ messages }` for a session |
| `GET` | `/sessions/:id/status` | `{ streaming: boolean, sdkSessionId }` |
| `GET` | `/sessions/:id/config` | `{ gitbotId, sessionId, agent, model, variant, mode, permissionMode }` |
| `PATCH` | `/sessions/:id` | Change the permission mode, also mid-turn. Body: `{ permissionMode }`. Approvals already waiting that the new mode covers are resolved at once. Returns `{ sessionId, permissionMode }`. On Codex the change applies from the next turn |
| `GET` | `/sessions/:id/permissions` | `{ pending: string[] }` — the `toolUseID`s still awaiting an answer |
| `POST` | `/sessions/:id/permission` | Answer an approval. Body: `{ toolUseID, approved: boolean }` |
| `POST` | `/sessions/:id/abort` | Stop a running turn |

`:id` is the `sessionId` from `/chat`. `config`, `status`, `permissions`, `abort` and `/events` also accept the agent's own session id (`sdkSessionId`), which is what a thread stores; answering an approval and `PATCH` need the `sessionId`.

`status` is also a reconciliation point for OpenCode: if the store still says `streaming: true` but `session.status` on the OpenCode server reports the session idle (a lost `session.idle` on the single, non-replayable event stream), the turn is finalized on the spot — `usage` and `done` are emitted to any connected stream and `streaming` comes back `false`. Turns younger than 5 s and turns waiting on an approval are never reconciled. A session OpenCode reports as `retry` goes through the same retry rule as the live stream (see below) instead of being treated as busy forever.

### `GET /runs`

`{ runs: [{ botId, threadId, gitbotId, activity, retry, startedAt }] }` — every bot with a turn in flight right now.

The chat derives its activity sentence from the event stream, so it only knows the bot whose thread is open. The bot rail needs all of them, which is what this snapshot is for: one in-memory read, no per-bot polling. `activity` is the same sentence the chat shows (`"Thinking…"`, `"Running Bash…"`, `"Waiting for your approval…"`); `retry` is `{ attempt, message }` while the provider keeps failing the request, `null` otherwise.

### Turns that would otherwise never end

A turn can stop making progress without failing, and then it used to stay `streaming: true` forever. Three guards now apply, all of them on the server so they work with no client attached:

- **The event stream re-subscribes.** OpenCode's `/event` is a single connection that can *end* without an error (server restart, dropped socket). A `for await` that finished would leave GitBot with no `session.idle`, no `session.error` and no `session.retry` for the rest of the process, so it is re-subscribed after 2 s.
- **A retry that cannot succeed is escalated.** `session.status` with `type: "retry"` is recorded. A message that says the route is permanently dead (retired client, unknown model, bad key, malformed request) escalates at once; any other retry escalates after 4 attempts or 90 s. Escalation rotates the routing group — the session is aborted first, because a prompt sent to a session that is still retrying is stored and never answered — and closes the turn with the real reason when the group cannot step further.
- **A watchdog settles stragglers.** Every 15 s, turns still marked running for more than 20 s are checked against `session.status`; an idle or absent session is finalized. This is the floor for a bot working in the background, where nobody is polling `status`.

Subagents in history: a `task` `tool_use` block carries `tool_use_id` plus `subagent: { childSessionId, agent, title, status }`. Its transcript is that child session's own history: `GET /sessions/<childSessionId>/history?agent=opencode&repoPath=<path>`.

## Event streams

| Method | Path | Description |
|---|---|---|
| `GET` | `/events?sessionId=<id>` | SSE stream for one session. Closes after `done`, `error` or `aborted` |
| `GET` | `/permissions/events` | SSE stream of every pending approval across all sessions |

Events carry a `seq` field and an SSE `id:`, so a client that reconnects with `Last-Event-ID` receives what it missed. A finished session replays its events and closes.

### Heartbeats

Both streams send the SSE comment `: ping\n\n` every 25 s while the connection is open, so a proxy or tunnel does not close a stream that is quiet between events (Cloudflare Tunnel drops an origin-silent stream at 125 s with error 524). A comment is not an event: it has no `id:`, no `event:` and no `data:`, and clients ignore it.

- `GITBOT_SSE_HEARTBEAT_MS` sets the interval in milliseconds. `0`, a negative value or a non-numeric value turns the heartbeat off.
- `/events` sends buffered events first. A session that is no longer running replays them and closes, with no heartbeat. A running session starts the timer and stops it on `done`, `error`, `aborted` or when the client disconnects.
- `/permissions/events` sends the first snapshot, then starts the timer; it stops when the client disconnects.

### `/events`

| Event | Payload | Meaning |
|---|---|---|
| `user_prompt` | `prompt`, `attachments?`, `variant?` | The prompt that started the turn. `variant` is the reasoning level used for this message, when one was requested |
| `system` | `subtype`, `data` or `session_id` | Agent session initialised |
| `assistant` | `content`, `parent_tool_use_id?` | Assistant text. On a subagent it carries `parent_tool_use_id` (the parent `task` callID) |
| `tool_use` | `tool_name`, `tool_input`, `tool_use_id?`, `parent_tool_use_id?` | The agent is calling a tool. Subagent calls carry `parent_tool_use_id` |
| `subagent` | `phase`, `parentToolUseId`, `childSessionId`, `agent?`, `title?`, `status` | A `task` spawned a child session (`started`), it finished (`finished`) or failed (`error`). OpenCode names the child in the task part's metadata, so the link is exact |
| `tool_result` | `tool_use_id`, `tool_name`, `output`, `exit_code`, `status` | A command finished (Codex) |
| `status` | `status`, `tool_name?`, `summary?` | Activity: `thinking`, `tool`, `tool_summary` |
| `permission_request` | `toolUseID`, `toolName`, `input` | The agent needs approval (Claude Code, OpenCode — Codex never asks; its permission mode selects a sandbox) |
| `result` | `subtype`, `cost`, `duration_ms`, `num_turns` | Turn statistics (Claude Code) |
| `agent_error` | `message` | The agent itself reported a problem — provider refused, bad model (OpenCode); a connection retry or transport fallback (Codex). Not terminal on its own: it is followed by a terminal event only if the turn actually fails |
| `agent_failover` | `group`, `from`, `to`, `reason`, `index`, `total` | A routing group moved to its next model because the previous one reported `quota`, `daily` or `provider`. The turn continues on `to` |
| `agent_failover_exhausted` | `group`, `name`, `reason`, `attempts[]` | No model left in the routing group. Followed by `error` |
| `usage` | `scope`, `usage`, `messageID?`, `context?`, `model?`, `parent_tool_use_id?` | Token/cost accounting (OpenCode only). `scope: "turn"` rides along after a real assistant snapshot (`messageID` names its message); `scope: "session"` lands once at turn end with the cumulative total and the resolved context window. A subagent's report carries `parent_tool_use_id`; its tokens count toward the turn total but never toward the parent's context window. See [Usage](#usage) |
| `done` | — | Turn finished |
| `aborted` | `message` | Turn was stopped |
| `error` | `message` | Turn failed |

### `/permissions/events`

| Event | Payload | Meaning |
|---|---|---|
| `permissions` | `{ permissions, sessions }` | Full snapshot of pending approvals plus the state of every live session |

The stream sends this snapshot once on connect and again on every change; it has no SSE `id:`. Each `permissions` entry has `sessionId`, `sdkSessionId`, `agent`, `repoPath`, `repoName`, `toolUseID`, `toolName` and `input`. Each `sessions` entry is `{ gitbotId, sessionId, status }`, where `status` is `awaiting_permissions` while the session has pending approvals, otherwise `running`, `done` or `error`.

## Usage

OpenCode threads report tokens, cost and context. Numbers arrive once per
assistant message, at step-finish (OpenCode sends a zero placeholder first;
that one is never emitted). The `usage` object:

```json
{
  "input": 182,        // prompt tokens, excluding cache reads
  "output": 2,
  "reasoning": 0,
  "cacheRead": 32512,
  "cacheWrite": 0,
  "cost": 0,
  "total": 32696
}
```

- `total` = input + output + reasoning + cacheRead + cacheWrite.
- Cost depends on the provider; many report `0`.
- The **window** (how much of the model's context is in use) is the newest
  assistant message's `input + cacheRead + cacheWrite` — not the sum across
  turns, because every turn re-reads the cache. It travels in `context`:

```json
{ "used": 123602, "limit": 1048576, "pct": 12 }
```

`limit` comes from OpenCode's `config.providers()` and is `null` (with no
percentage) when the model does not declare one.

| Method | Path | Description |
|---|---|---|
| `GET` | `/threads/:id/usage` | A thread's usage: `usage` (session-scoped report above) or `null` for non-OpenCode agents. Seeds the historical total from OpenCode once per process; restarts do not lose it |

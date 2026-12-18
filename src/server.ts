import { randomUUID } from "crypto";
import http from "node:http";
import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  createHttpServer,
  setupShutdown,
  handleWorkspaceRoutes,
  createSession,
  shouldAutoApprove,
  sessions,
  emitEvent,
  scheduleCleanup,
  sseHeaders,
  writeSseEvent,
  startSseHeartbeat,
  parseQuery,
  parsePathParam,
  jsonOk,
  jsonError,
  readJsonBody,
  permissionsEmitter,
  buildPermissionsDump,
  buildSessionsDump,
  notifyPermissionsChanged,
  IRequest,
  IResponse,
  type PermissionMode,
  type BotPreset,
} from "./server-common";
import { initAgent as initClaudeCode, runAgent as runClaudeCode, listSessions as listClaudeSessions, loadTranscript } from "./start-claude-code";
import { initAgent as initOpencode, stopAgent as stopOpencode, runAgent as runOpencode, listSessions as listOpencodeSessions, getSessionHistory, abortSession as opencodeAbort, forgetAbortedSession, respondPermission as opencodePermission, reconcileTurnStatus, getOpencodeClientForDir } from "./start-opencode";
import { summarizeHandoff } from "./handoff";
import { initAgent as initCodex, runAgent as runCodex, listSessions as listCodexSessions, loadTranscript as loadCodexTranscript } from "./start-codex";
import { handleBotRoutes } from "./bot-routes";
import { handleMarketplaceRoutes } from "./marketplace-proxy";
import {
  getBot,
  getThread,
  touchThread,
  updateThread,
  botNeedsSetup,
  DEFAULT_BOT_AGENT,
  dataDir,
  listBots,
} from "./bot-store";
import { bootstrap } from "./bootstrap";
import { botPermissionToSession } from "./server-common";
import { resolveAttachments, publicAttachment, mentionText, filePartFor, type PendingAttachment } from "./attachments";
import { getModelInfo, initContextLimits } from "./usage";
import { uiFileFor } from "./static-ui";
import { refreshAllDynamicGroups } from "./routing";
import { resolveSkills } from "./skills";
import { enforceCloudAuth, handleCloudRoutes, resolveSession, readCloudConfig, ghUserId } from "./cloud-auth";

function checkAuth(req: IRequest, res: IResponse, query: Record<string, string>): boolean {
  const origin = new URL(req.url ?? "http://localhost", "http://localhost").hostname;
  const isLoopback = origin === "127.0.0.1" || origin === "localhost";
  if (isLoopback) return true;
  const token = query.token;
  if (!token) {
    jsonError(res, 401, "Token de autorización requerido. Usa ?token=<value>");
    return false;
  }
  return true;
}

export async function handleRequest(
  req: IRequest,
  res: IResponse,
  availableAgents: string[],
  workspaceCwd: string,
): Promise<void> {
  const url = req.url ?? "/";
  const method = req.method ?? "GET";
  const path = url.split("?")[0];
  const query = parseQuery(url);

  // Cloud mode has its own gate; local mode keeps the legacy token check.
  if (!enforceCloudAuth(req, res)) return;
  if (!checkAuth(req, res, query)) return;

  // Cloud mode: the caller's id, for per-user isolation of sessions/threads.
  // undefined in local mode (no owner concept there).
  const cloudSession = readCloudConfig().cloudMode ? resolveSession(req, readCloudConfig()) : null;
  const callerUser = cloudSession?.ok ? ghUserId(cloudSession.session) : undefined;
  const ownsSession = (s: { cloudUser?: string }) =>
    !callerUser || !s.cloudUser || s.cloudUser === callerUser;

  // CORS preflight
  if (method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, PATCH, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Last-Event-ID, X-Client-Version, X-Daytona-Skip-Preview-Warning",
    });
    res.end();
    return;
  }

  // SPA served by createHttpServer's listener — only handle API routes here
  if (method === "GET" && (path === "/" || path === "")) return;

  try {
    // Cloud auth + GitHub repo selector (no-op unless cloud mode is on)
    if (await handleCloudRoutes(req, res, workspaceCwd)) return;

    // Marketplace: proxied to the gitbot-api service
    if (await handleMarketplaceRoutes(req, res)) return;

    // Workspace + file system routes
    if (await handleWorkspaceRoutes(req, res, workspaceCwd, availableAgents)) return;

    // Bot hub: /bots and /threads
    if (await handleBotRoutes(req, res, workspaceCwd)) return;

    // GET /sessions
    if (method === "GET" && path === "/sessions") {
      const repoPath = query.repoPath ?? workspaceCwd;
      const agent = query.agent as "claude-code" | "opencode" | "codex" | undefined;

      if (!agent || agent === "claude-code") {
        const list = await listClaudeSessions(repoPath);
        jsonOk(res, { sessions: list });
        return;
      }
      if (agent === "opencode") {
        const list = await listOpencodeSessions(repoPath);
        jsonOk(res, { sessions: list });
        return;
      }
      if (agent === "codex") {
        const list = await listCodexSessions(repoPath);
        jsonOk(res, { sessions: list });
        return;
      }
      jsonOk(res, { sessions: [] });
      return;
    }

    // GET /runs — which bots are working right now, and at what.
    // The chat derives its activity from the event stream, so it only knows the
    // bot whose thread is open. The rail needs every bot, hence this snapshot:
    // one in-memory read, no per-bot polling.
    if (method === "GET" && path === "/runs") {
      const runs = [...sessions.values()]
        .filter((store) => store.status === "running" && !!store.botPreset?.id && ownsSession(store))
        .map((store) => ({
          botId: store.botPreset!.id,
          threadId: store.threadId ?? null,
          gitbotId: store.gitbotId,
          activity: store.activity ?? null,
          retry: store.retry ? { attempt: store.retry.attempt, message: store.retry.message } : null,
          startedAt: store.turnStartedAt ?? null,
        }));
      jsonOk(res, { runs });
      return;
    }

    // GET /sessions/:id/history
    const historyId = parsePathParam(path, "/sessions/")?.replace(/\/history$/, "");
    if (method === "GET" && path.endsWith("/history") && historyId) {
      const store = sessions.get(historyId);
      if (!store) {
        const agentParam = query.agent as "claude-code" | "opencode" | "codex" | undefined;
        if (agentParam === "opencode") {
          const history = await getSessionHistory(historyId, query.repoPath ?? workspaceCwd);
          jsonOk(res, { messages: history });
        } else if (agentParam === "codex") {
          const repoPath = query.repoPath ?? workspaceCwd;
          const history = await loadCodexTranscript(historyId, repoPath);
          jsonOk(res, { messages: history });
        } else {
          const repoPath = query.repoPath ?? workspaceCwd;
          const history = await loadTranscript(historyId, repoPath);
          jsonOk(res, { messages: history });
        }
        return;
      }
      if (store.agent === "opencode" && store.sdkSessionId) {
        const history = await getSessionHistory(store.sdkSessionId, store.repoPath);
        jsonOk(res, { messages: history });
      } else if (store.agent === "codex") {
        if (!store.sdkSessionId) {
          jsonOk(res, { messages: [] });
          return;
        }
        const history = await loadCodexTranscript(store.sdkSessionId, store.repoPath);
        jsonOk(res, { messages: history });
      } else {
        const history = await loadTranscript(store.sdkSessionId ?? historyId, store.repoPath);
        jsonOk(res, { messages: history });
      }
      return;
    }

    // GET /sessions/:id/config
    const configId = parsePathParam(path, "/sessions/")?.replace(/\/config$/, "");
    if (method === "GET" && path.endsWith("/config") && configId) {
      const store = sessions.get(configId)
        ?? [...sessions.values()].find(s => s.sdkSessionId === configId);
      if (!store) { jsonError(res, 404, "Session not found"); return; }
      if (!ownsSession(store)) { jsonError(res, 403, "Session belongs to another user"); return; }
      jsonOk(res, {
        gitbotId: store.gitbotId,
        sessionId: store.sdkSessionId,
        agent: store.agent,
        model: store.model ?? null,
        variant: store.variant ?? null,
        mode: store.mode ?? null,
        permissionMode: store.permissionMode,
      });
      return;
    }

    // GET /sessions/:id/status
    const statusId = parsePathParam(path, "/sessions/")?.replace(/\/status$/, "");
    if (method === "GET" && path.endsWith("/status") && statusId) {
      const store = sessions.get(statusId)
        ?? [...sessions.values()].find(s => s.sdkSessionId === statusId);
      if (!store) { jsonError(res, 404, "Session not found"); return; }
      if (!ownsSession(store)) { jsonError(res, 403, "Session belongs to another user"); return; }
      // A lost `session.idle` would otherwise leave the client polling a turn
      // that already answered. Reconcile lazily: this endpoint is exactly what
      // the UI asks when it wants to know whether to keep spinning.
      if (store.status === "running") {
        await reconcileTurnStatus(store).catch(() => false);
      }
      jsonOk(res, {
        streaming: store.status === "running",
        sdkSessionId: store.sdkSessionId ?? null,
        // When the running turn started, so a reattached chat can keep its
        // "Thinking… 47s" honest instead of restarting the clock at 0.
        turnStartedAt: store.status === "running" ? (store.turnStartedAt ?? null) : null,
      });
      return;
    }

    // GET /sessions/:id/permissions — which tool requests are still awaiting an
    // answer. A client rejoining a running turn replays events it has already
    // seen, and must not re-offer approvals that were resolved while it was away.
    const permsId = parsePathParam(path, "/sessions/")?.replace(/\/permissions$/, "");
    if (method === "GET" && path.endsWith("/permissions") && permsId) {
      const store = sessions.get(permsId)
        ?? [...sessions.values()].find(s => s.sdkSessionId === permsId);
      if (!store) { jsonError(res, 404, "Session not found"); return; }
      if (!ownsSession(store)) { jsonError(res, 403, "Session belongs to another user"); return; }
      jsonOk(res, { pending: [...store.pendingPermissions.keys()] });
      return;
    }

    // POST /sessions/:id/abort
    const abortId = parsePathParam(path, "/sessions/")?.replace(/\/abort$/, "");
    if (method === "POST" && path.endsWith("/abort") && abortId) {
      const store = sessions.get(abortId)
        ?? [...sessions.values()].find(s => s.sdkSessionId === abortId);
      if (!store) { jsonError(res, 404, "Session not found"); return; }
      if (!ownsSession(store)) { jsonError(res, 403, "Session belongs to another user"); return; }
      if (store.status !== "running") { jsonOk(res, { ok: true }); return; }
      if (store.agent === "claude-code" && store.abortController) {
        store.abortController.abort();
      } else if (store.agent === "codex" && store.abortController) {
        store.abortController.abort();
      } else if (store.agent === "opencode" && store.sdkSessionId) {
        const abortedSdkId = store.sdkSessionId;
        await opencodeAbort(abortedSdkId, store.repoPath).catch(() => {});
        // An aborted OpenCode session keeps replying "Aborted Retry" to every
        // later prompt, so the next turn must create a fresh session. But keep
        // the thread's sdkSessionId so the chat can still show this turn's
        // history when reopened — clearing it made the messages vanish even
        // though OpenCode still had them (GIT-CHAT-3). A flag marks the id as
        // dead for the *next* turn only.
        if (store.threadId) {
          // Snapshot the dead session while it is still reachable. Once the
          // thread re-binds to the fresh session the old id is orphaned, and
          // GitBot has no other handle on that conversation (GIT-CHAT-4).
          let handoff: { sessionId: string; summary: string; createdAt: string } | undefined;
          try {
            const summary = summarizeHandoff(await getSessionHistory(abortedSdkId, store.repoPath));
            if (summary) {
              handoff = { sessionId: abortedSdkId, summary, createdAt: new Date().toISOString() };
            }
          } catch (err: any) {
            console.warn("[abort] handoff snapshot failed:", err?.message);
          }
          updateThread(store.threadId, {
            replaceSessionOnNextTurn: true,
            ...(handoff ? { handoff } : {}),
          });
        }
        store.sdkSessionId = "";
        forgetAbortedSession(abortedSdkId);
        store.status = "done";
        store.pendingPermissions.clear();
        notifyPermissionsChanged();
        emitEvent(store, "aborted", { message: "Aborted by user" });
        scheduleCleanup(store);
      }
      console.log(`[abort] session ${abortId}`);
      jsonOk(res, { ok: true });
      return;
    }

    // POST /sessions/:id/permission
    const permBase = parsePathParam(path, "/sessions/")?.replace(/\/permission$/, "");
    if (method === "POST" && path.endsWith("/permission") && permBase) {
      // Same lookup as the GET above: a reattached chat holds the OpenCode
      // sdkSessionId, not GitBot's own session key.
      const store = sessions.get(permBase)
        ?? [...sessions.values()].find(s => s.sdkSessionId === permBase);
      if (!store) { jsonError(res, 404, "Session not found"); return; }
      if (!ownsSession(store)) { jsonError(res, 403, "Session belongs to another user"); return; }
      const body = await readJsonBody(req, res);
      if (body === null) return;
      const { toolUseID, approved, updatedInput } = body;
      if (!toolUseID) { jsonError(res, 400, "toolUseID is required"); return; }
      console.log(`[permission] id=${toolUseID} approved=${approved}`);

      if (store.agent === "claude-code") {
        const pending = store.pendingPermissions.get(toolUseID);
        if (pending) {
          store.pendingPermissions.delete(toolUseID);
          notifyPermissionsChanged();
          pending.resolve(approved
            ? { behavior: "allow", updatedInput: updatedInput ?? pending.input }
            : { behavior: "deny", message: "User denied" }
          );
        }
      } else if (store.agent === "opencode" && store.sdkSessionId) {
        const pending = store.pendingPermissions.get(toolUseID);
        if (pending) {
          store.pendingPermissions.delete(toolUseID);
          notifyPermissionsChanged();
          // For subagent permissions, respond on the child sdkSessionId that actually raised the request.
          const respondSdkId = pending.askedBySdkSessionId ?? store.sdkSessionId;
          await opencodePermission(respondSdkId, toolUseID, approved, store.repoPath).catch((err: any) => {
            console.error("Permission response failed:", err.message);
          });
        }
      }
      jsonOk(res, { ok: true });
      return;
    }

    // POST /chat
    if (method === "POST" && path === "/chat") {
      const body = await readJsonBody(req, res);
      if (body === null) return;
      let { repoPath, agent, sessionId: existingId, model, permissionMode, variant } = body;
      const { prompt, attachments, threadId } = body;
      let effectivePrompt = prompt;
      let { mode } = body;
      // attachments: Array<{ url: string }> | undefined

      // A threadId comes from the bot hub: it supplies the repo, the resume handle
      // and the bot preset, so the client need not repeat them.
      let botPreset: BotPreset | undefined;
      if (threadId) {
        const thread = getThread(threadId);
        if (!thread) { jsonError(res, 404, "Thread not found"); return; }
        const bot = getBot(thread.botId);
        if (!bot) { jsonError(res, 404, "Bot not found"); return; }
        repoPath = thread.repoPath;
        // An explicit thread choice wins; older threads without one inherit
        // the bot's configured agent.
        agent = thread.agent ?? bot.agent ?? DEFAULT_BOT_AGENT;
        if (!availableAgents.includes(agent)) {
          jsonError(res, 400, `${bot.name} runs on ${agent}, which is not installed on this machine`, {
            agentUnavailable: agent,
          });
          return;
        }
        if (thread.agent !== agent) updateThread(threadId, { agent });
        // A previous turn was aborted: its OpenCode session is dead, so don't
        // resume it. Drop the resume handle for THIS turn (runAgent creates a
        // fresh session). Keep the flag set until bindSession overwrites the id
        // with the new session; the old id stays meanwhile so reopening the
        // chat still shows the aborted turn's history (GIT-CHAT-3).
        existingId = thread.replaceSessionOnNextTurn ? undefined : thread.sdkSessionId ?? undefined;
        if (thread.replaceSessionOnNextTurn && thread.handoff?.summary && !thread.handoff.injected) {
          effectivePrompt = [
            "CONTEXTO DE LA SESIÓN ANTERIOR (abortada por el usuario; el thread sigue siendo el mismo):",
            thread.handoff.summary,
            "---",
            prompt ?? "",
          ].join("\n\n");
          updateThread(threadId, { handoff: { ...thread.handoff, injected: true } });
        }
        model = model ?? bot.model;
        // Bot presets speak their own vocabulary ("auto-approve", "plan"); the
        // session speaks PermissionMode. Translate, or nothing auto-approves.
        const botPermission = botPermissionToSession(bot.permissionMode, agent);
        permissionMode = permissionMode ?? botPermission.permissionMode;
        mode = mode ?? botPermission.mode;
        const isSetup = thread.kind === "setup";
        // Work waits on setup; the setup thread itself is exempt, since it is
        // the thing that clears the block.
        if (!isSetup && botNeedsSetup(bot)) {
          jsonError(res, 409, `${bot.name} still needs to set up this machine`, {
            setupRequired: true,
            setupThreadId: bot.setupThreadId,
          });
          return;
        }
        botPreset = {
          id: bot.id,
          name: bot.name,
          instructions: bot.instructions,
          // The allow-list fences the bot's work. Its setup run prepares the
          // machine, which can need tools the job itself never uses.
          allowedTools: isSetup ? undefined : bot.allowedTools,
          disallowedTools: bot.disallowedTools,
          // Skills are resolved against the thread's repo: the same bot in two
          // checkouts sees each checkout's own copy. A setup run is about the
          // machine, so it carries none.
          ...(isSetup ? {} : { skills: resolveSkills(bot.skills, repoPath) }),
          temperature: bot.temperature,
          tools: bot.tools,
          ...(isSetup ? { setup: true, setupInstructions: bot.setupInstructions } : {}),
        };
      }

      if (!repoPath) { jsonError(res, 400, "repoPath is required"); return; }
      if (!prompt && (!Array.isArray(attachments) || attachments.length === 0)) {
        jsonError(res, 400, "prompt or attachments is required"); return;
      }
      if (attachments != null && !Array.isArray(attachments)) {
        jsonError(res, 400, "attachments must be an array"); return;
      }
      if (agent !== "claude-code" && agent !== "opencode" && agent !== "codex") {
        jsonError(res, 400, "agent must be claude-code, opencode, or codex");
        return;
      }
      if (!availableAgents.includes(agent)) {
        jsonError(res, 400, `Agent '${agent}' is not available`);
        return;
      }

      // Validate every attachment before a session is touched: outside-repo
      // paths, unsupported types and oversized binaries fail with a 400 the
      // composer can show, not a half-started turn.
      let pendingAttachments: PendingAttachment[] = [];
      try {
        pendingAttachments = await resolveAttachments(attachments, repoPath);
      } catch (err: any) {
        jsonError(res, 400, err?.message ?? "Invalid attachments");
        return;
      }
      const attachmentMeta = pendingAttachments.map(publicAttachment);

      let store = existingId ? sessions.get(existingId) : undefined;

      // Cloud mode: who is asking. BYOK keys are per user, so the session
      // carries the id and runAgent loads that user's keys before the turn.
      const cloudUser = callerUser;
      if (store && !ownsSession(store)) {
        jsonError(res, 403, "Session belongs to another user");
        return;
      }

      // Reasoning variant is an OpenCode lever, and only for models that
      // declare it. Validate before the turn starts so a typo is a 400, not
      // a failed prompt. `null` / "" clears it (model default).
      if (variant !== undefined && variant !== null && variant !== "") {
        if (typeof variant !== "string") {
          jsonError(res, 400, "variant must be a string"); return;
        }
        if (agent !== "opencode") {
          jsonError(res, 400, "variant is only supported with opencode"); return;
        }
        const effectiveModel = model ?? store?.model;
        const slash = effectiveModel ? effectiveModel.indexOf("/") : -1;
        if (slash > 0) {
          const info = getModelInfo(effectiveModel!.slice(0, slash), effectiveModel!.slice(slash + 1));
          if (info && !info.variants.includes(variant)) {
            jsonError(
              res,
              400,
              `${effectiveModel} does not offer variant '${variant}'` +
                (info.variants.length ? ` (offers: ${info.variants.join(", ")})` : " (it has no variants)"),
            );
            return;
          }
        }
      } else if (variant === "" || variant === null) {
        variant = undefined;
      }

      // The event is the client-visible contract (metadata only); the bytes
      // ride on the store. Claude Code / Codex keep their legacy `{ url }`
      // shape so nothing changes for them.
      const userPrompt = agent === "opencode"
        ? (effectivePrompt ?? "")
        : [effectivePrompt, mentionText(pendingAttachments)].filter(Boolean).join("\n\n");
      const storedAttachments = agent === "opencode"
        ? attachmentMeta
        : await Promise.all(
            pendingAttachments
              .filter((a) => a.kind === "image")
              .map(async (a) => ({ url: a.dataUrl ?? (await filePartFor(a)).url })),
          );

      if (store) {
        if (store.status === "running") {
          jsonError(res, 409, "Session is already running");
          return;
        }
        store.status = "running";
        notifyPermissionsChanged();
        store.events = [];
        store.seq = 0;
        if (model) store.model = model;
        // Per message: omitting the variant means the model default, never
        // "keep the previous level".
        store.variant = variant;
        if (mode) store.mode = mode;
        if (permissionMode) store.permissionMode = permissionMode as PermissionMode;
        if (threadId) { store.threadId = threadId; store.botPreset = botPreset; }
        store.pendingAttachments = pendingAttachments;
        if (cloudUser) store.cloudUser = cloudUser;
        emitEvent(store, 'user_prompt', { prompt: userPrompt, ...(variant ? { variant } : {}), ...(storedAttachments.length ? { attachments: storedAttachments } : {}) });
      } else {
        const gitbotId = existingId ?? randomUUID();
        store = createSession(gitbotId, agent, repoPath, model, mode, permissionMode as PermissionMode | undefined, { threadId, preset: botPreset });
        if (cloudUser) store.cloudUser = cloudUser;
        store.variant = variant;
        if (existingId) {
          store.sdkSessionId = existingId;
        }
        store.pendingAttachments = pendingAttachments;
        emitEvent(store, 'user_prompt', { prompt: userPrompt, ...(variant ? { variant } : {}), ...(storedAttachments.length ? { attachments: storedAttachments } : {}) });
        notifyPermissionsChanged();
      }

      const s = store;
      if (threadId) touchThread(threadId, prompt ?? '');

      // Anything thrown past runAgent's own handling would otherwise leave the
      // session pinned to "running": every later message on the thread answers
      // 409 for as long as the server lives, and the event stream — which only
      // closes on done/error/aborted — hangs the client that is watching it.
      // Each runAgent already reports its own failures and lands on "error"
      // before returning, so the status check makes this a no-op on every path
      // that handled itself.
      const onRunRejected = (err: any) => {
        console.error("[runAgent] unhandled:", err);
        if (s.status === "running") {
          emitEvent(s, "error", { message: err?.message ?? `${agent} failed to start` });
          s.status = "error";
          notifyPermissionsChanged();
        }
      };

      if (agent === "claude-code") {
        runClaudeCode(s).catch(onRunRejected);
      } else if (agent === "codex") {
        runCodex(s).catch(onRunRejected);
      } else {
        runOpencode(s).catch(onRunRejected);
      }

      jsonOk(res, { sessionId: s.gitbotId });
      return;
    }

    // GET /events?sessionId=X
    if (method === "GET" && path === "/events") {
      const sessionId = query.sessionId;
      if (!sessionId) { jsonError(res, 400, "sessionId is required"); return; }

      const store = sessions.get(sessionId)
        ?? [...sessions.values()].find(s => s.sdkSessionId === sessionId);
      if (!store) { jsonError(res, 404, "Session not found"); return; }
      if (!ownsSession(store)) { jsonError(res, 403, "Session belongs to another user"); return; }

      const lastSeq = parseInt(req.headers["last-event-id"] as string ?? "0", 10) || 0;

      res.writeHead(200, sseHeaders());

      for (const event of store.events) {
        if (event.seq > lastSeq) {
          writeSseEvent(res, event);
        }
      }

      if (store.status !== "running") {
        res.end();
        return;
      }

      const stopHeartbeat = startSseHeartbeat(res);
      const cleanup = () => {
        stopHeartbeat();
        store.emitter.off("event", listener);
      };
      const listener = (event: any) => {
        writeSseEvent(res, event);
        if (event.type === "done" || event.type === "error" || event.type === "aborted") {
          cleanup();
          res.end();
        }
      };

      store.emitter.on("event", listener);

      req.on("close", cleanup);

      return;
    }

    // GET /permissions/events
    if (method === "GET" && path === "/permissions/events") {
      res.writeHead(200, sseHeaders());

      const sendDump = (permissions: ReturnType<typeof buildPermissionsDump>, sessions: ReturnType<typeof buildSessionsDump>) => {
        if (res.writableEnded) return;
        res.write(`event: permissions\ndata: ${JSON.stringify({ permissions, sessions })}\n\n`);
      };

      sendDump(buildPermissionsDump(), buildSessionsDump());

      const stopHeartbeat = startSseHeartbeat(res);
      permissionsEmitter.on("update", sendDump);
      req.on("close", () => {
        stopHeartbeat();
        permissionsEmitter.off("update", sendDump);
      });

      return;
    }

    // PATCH /sessions/:id — update session settings mid-run
    if (method === "PATCH" && path.startsWith("/sessions/")) {
      const sessionId = path.slice("/sessions/".length);
      // sdkSessionId fallback: a reattached chat holds OpenCode's session id.
      const store = sessions.get(sessionId)
        ?? [...sessions.values()].find(s => s.sdkSessionId === sessionId);
      if (!store) { jsonError(res, 404, "Session not found"); return; }
      if (!ownsSession(store)) { jsonError(res, 403, "Session belongs to another user"); return; }

      const body = await readJsonBody(req, res);
      if (body === null) return;
      if (body.permissionMode !== undefined) {
        const valid: PermissionMode[] = ["ask-permissions", "allow-all-edits", "yolo"];
        if (!valid.includes(body.permissionMode)) {
          jsonError(res, 400, "Invalid permissionMode"); return;
        }
        store.permissionMode = body.permissionMode as PermissionMode;

        if (store.agent === "claude-code") {
          for (const [id, perm] of store.pendingPermissions) {
            if (shouldAutoApprove(store.agent, perm.toolName, store.permissionMode)) {
              store.pendingPermissions.delete(id);
              perm.resolve({ behavior: "allow", updatedInput: perm.input });
            }
          }
          notifyPermissionsChanged();
        } else if (store.agent === "codex") {
          // codex applies approvalPolicy at thread start — mode change takes effect next turn
        } else if (store.agent === "opencode" && store.sdkSessionId) {
          for (const [id, perm] of store.pendingPermissions) {
            if (shouldAutoApprove(store.agent, perm.toolName, store.permissionMode)) {
              store.pendingPermissions.delete(id);
              const respondSdkId = perm.askedBySdkSessionId ?? store.sdkSessionId;
              await opencodePermission(respondSdkId, id, true, store.repoPath).catch(() => {});
            }
          }
          notifyPermissionsChanged();
        }
      }

      jsonOk(res, { sessionId: store.gitbotId, permissionMode: store.permissionMode });
      return;
    }

    jsonError(res, 404, "Not found");
  } catch (err: any) {
    console.error("[request] unhandled error:", err.message);
    if (!res.headersSent) {
      jsonError(res, 500, "Internal server error");
    }
  }
}

export async function start(
  network: string = "local",
  portOverride?: number,
  caffeinate: boolean = false,
  doBootstrap: boolean = false,
) {
  const workspaceCwd = process.cwd();
  console.log(`gitbot — starting workspace server in ${workspaceCwd}`);

  // Only one server may hold the hub. Windows lets a second process bind the
  // same port through SO_REUSEADDR, and three stale instances once served
  // requests in turns — each one with the build of its own start time, so the
  // API behaved like three different servers behind one address.
  const lockPath = join(dataDir(), "server.lock");
  if (existsSync(lockPath)) {
    let otherPid = 0;
    try { otherPid = Number(readFileSync(lockPath, "utf8").trim()); } catch { /* unreadable: retake */ }
    let alive = false;
    if (otherPid && otherPid !== process.pid) {
      try { process.kill(otherPid, 0); alive = true; } catch { /* dead: stale lock */ }
    }
    if (alive) {
      console.error(`gitbot server is already running (pid ${otherPid}).`);
      console.error(`Stop it first, or delete ${lockPath} if it is a stale lock.`);
      process.exit(1);
    }
  }
  writeFileSync(lockPath, String(process.pid));

  // Claude Code refuses to spawn inside another Claude Code session, which would
  // otherwise surface only as an opaque "exited with code 1" on the first message.
  if (process.env.CLAUDECODE) {
    console.warn(`  warning: CLAUDECODE is set — this shell is inside a Claude Code session.`);
    console.warn(`  The claude-code agent will refuse to start. Run gitbot from a plain terminal,`);
    console.warn(`  or launch it with: env -u CLAUDECODE gitbot start -p <port>`);
  }

  const claudeAvailable = await initClaudeCode();
  const opencodeAvailable = await initOpencode();
  const codexAvailable = await initCodex();
  const availableAgents: string[] = [
    ...(claudeAvailable ? ["claude-code"] : []),
    ...(opencodeAvailable ? ["opencode"] : []),
    ...(codexAvailable ? ["codex"] : []),
  ];
  console.log(`  available agents: ${availableAgents.join(", ") || "none"}`);

  const { server, caffeinatePid } = await createHttpServer({
    portOverride,
    caffeinate,
    network,
    label: "gitbot server",
  });

  // --- First-start bootstrap -------------------------------------------
  // When no bots exist yet, offer (or run) team creation so the project is
  // usable right away instead of showing an empty bot list.
  const existingBots = listBots();
  if (doBootstrap) {
    if (existingBots.length) {
      console.log(`  bootstrap: ${existingBots.length} bot(s) already exist — skipping team creation.`);
    } else {
      console.log("  bootstrap: no bots yet — creating team from Magpie probe…");
      await bootstrap(workspaceCwd).catch((err) => {
        console.error(`  bootstrap failed: ${err?.message ?? err}`);
      });
    }
  } else if (!existingBots.length) {
    console.log(
      "  No bots in this project yet. Run `gitbot start --bootstrap` to probe Magpie,",
      "create the full team (routing groups + bots) and write agent .md files.",
    );
  }

  server.on("request", (req: http.IncomingMessage, res: http.ServerResponse) => {
    // UI files are answered by createHttpServer's listener
    if (uiFileFor(req.method, req.url)) return;
    handleRequest(req as unknown as IRequest, res as unknown as IResponse, availableAgents, workspaceCwd);
  });

  process.on("exit", stopOpencode);

  // Dynamic routing groups pull their model list from a provider's live
  // catalog, so they are re-synced at startup and on a timer. A transient
  // gateway outage never empties them: refresh keeps the last snapshot. Set
  // GITBOT_DYNAMIC_REFRESH_MS=0 to disable the timer (startup refresh still runs).
  refreshAllDynamicGroups()
    .then(({ refreshed, failed, failedNames }) => {
      if (refreshed || failed) {
        const who = failedNames.length ? ` (${failedNames.join(", ")})` : "";
        console.log(`  dynamic groups: ${refreshed} refreshed, ${failed} failed${who}`);
      }
    })
    .catch((err) => console.warn("[routing] startup refresh failed:", err?.message));
  const refreshMs = Number(process.env.GITBOT_DYNAMIC_REFRESH_MS ?? 600_000);
  const timer =
    Number.isFinite(refreshMs) && refreshMs > 0
      ? setInterval(() => {
          refreshAllDynamicGroups().catch((err) =>
            console.warn("[routing] periodic refresh failed:", err?.message),
          );
          // Capabilities (vision/PDF/context window) come from OpenCode's
          // config.providers(): a model added or changed while running would
          // otherwise keep the startup snapshot until the next restart. The
          // refresh is cheap and fails silently — the last good cache stays.
          getOpencodeClientForDir("")
            .then((client) => initContextLimits(client))
            .catch((err) => console.warn("[usage] capability refresh failed:", err?.message));
        }, refreshMs)
      : null;
  timer?.unref?.();

  setupShutdown(() => {
    if (timer) clearInterval(timer);
    try { unlinkSync(lockPath); } catch { /* already gone */ }
    stopOpencode();
    server.close(() => process.exit(0));
  }, caffeinatePid);
}

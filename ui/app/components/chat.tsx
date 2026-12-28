"use client";

import ShareDropdown, { moveMenuFocus } from "./share-dropdown";
import AnimatedActionIcon from "./animated-action-icon";
import { ArrowDownIcon } from "@animateicons/react/lucide/arrow-down-icon";
import { ArrowUpIcon } from "@animateicons/react/lucide/arrow-up-icon";
import { CheckIcon } from "@animateicons/react/lucide/check-icon";
import { CopyIcon } from "@animateicons/react/lucide/copy-icon";
import { CircleStopIcon } from "@animateicons/react/lucide/circle-stop-icon";
import { EllipsisIcon } from "@animateicons/react/lucide/ellipsis-icon";
import { MessageSquarePlusIcon } from "@animateicons/react/lucide/message-square-plus-icon";
import { RefreshCwIcon } from "@animateicons/react/lucide/refresh-cw-icon";
import { HistoryIcon } from "@animateicons/react/lucide/history-icon";
import { UserIcon } from "@animateicons/react/lucide/user-icon";
import { ShieldCheckIcon } from "@animateicons/react/lucide/shield-check-icon";
import { PencilIcon } from "@animateicons/react/lucide/pencil-icon";
import { ZapIcon } from "@animateicons/react/lucide/zap-icon";
import { FileTextIcon } from "@animateicons/react/lucide/file-text-icon";
import { ChevronDownIcon } from "@animateicons/react/lucide/chevron-down-icon";
import { PaperclipIcon } from "@animateicons/react/lucide/paperclip-icon";
import { FolderIcon } from "@animateicons/react/lucide/folder-icon";
import { XIcon } from "@animateicons/react/lucide/x-icon";
import { BellIcon } from "@animateicons/react/lucide/bell-icon";
import { BellOffIcon } from "@animateicons/react/lucide/bell-off-icon";

import { Fragment, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";

import LoadingState from "./loading-state";
import ModelPickerPopover, { providerIcon, type ModelOption } from "./chat-ui/model-picker-popover";
import PromptHistoryOverlay, { type HistoryPrompt } from "./chat-ui/prompt-history-overlay";
import Reasoning from "./chat-ui/reasoning";
import PlanApprovalCard from "./chat-ui/plan-approval-card";
import TextShimmer from "./chat-ui/text-shimmer";
import RichText from "./chat-ui/rich-text";
import { DaySeparator } from "./chat-ui/day-separator";
import useGlobalShortcuts from "../hooks/use-global-shortcuts";
import { SHORTCUTS, formatShortcut, type ShortcutId } from "../lib/shortcuts";
import BotFace from "./bot-face";
import BotName from "./bot-name";
import {
  ApiError,
  getMessages,
  getModelCapabilities,
  getPendingPermissions,
  getRoutingGroups,
  getSessionConfig,
  getSessionHistory,
  getSessionStatus,
  patchPermissionMode,
  patchThread,
  postAbort,
  postChat,
  postPermission,
  postRevert,
  postUnrevert,
  listDir,
  browseEntries,
  searchFiles,
  streamUrl,
  type ChatAttachment,
  type ChatPermissionMode,
  type DirEntry,
  type ModelCapabilities,
  type RoutingGroup,
} from "../lib/api";
import {
  applyMention,
  attachmentId,
  attachmentKindFor,
  ATTACHMENT_MAX_BYTES,
  formatBytes,
  MAX_ATTACHMENTS,
  mentionQueryAt,
  mimeForFilename,
  readFileAsDataUrl,
  type PendingAttachment,
} from "../lib/attachments";
import { EDIT_TOOLS, type HistoryMsg, type PermRequest, type ThreadFull } from "../lib/gitbot";
import type { AvatarPref } from "../lib/avatar-prefs";
import { useMascotPointerFollow } from "../lib/use-mascot-pointer-follow";
import { useScrollEdge } from "../lib/use-scroll-edge";
import { useStatusFavicon } from "../lib/status-favicon";
import { isMuted, setMuted, requestNotifyPermission } from "../lib/notify-sound";
import { groupTools, normalizeToolChip, toolSummary, type ToolChip } from "../lib/tool-ui";
import { presentSetupText, readSetupNeedsInput } from "../lib/setup";
import RunSummary, { ActionRow } from "./run-summary";
import QueueTray from "./queue-tray";
import Context from "./chat-ui/context";
import { StoppedRun } from "./chat-ui/stopped-run";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { getLocale, t, useLocale, type MessageKey } from "../lib/locale";

// Ordered segments: text and tool calls interleave exactly as they
// arrived, so a turn reads text → tool → text → tool instead of all
// text on top and all tools below.
type Seg =
  | { kind: "text"; text: string }
  | { kind: "tools"; tools: ToolChip[] };
/** A file part that rode with a message: an image preview or a PDF chip. */
type FileChip = { name: string; mime: string; url: string };

// Persistent drafts: one localStorage entry per thread id
// (gitbot:draft:<threadId>), so a draft typed in one thread is
// restored when the user comes back to it.
function draftStorageKey(threadId: string) {
  return `gitbot:draft:${threadId}`;
}

function loadPersistedDraft(threadId: string): string {
  try {
    return localStorage.getItem(draftStorageKey(threadId)) ?? "";
  } catch {
    return "";
  }
}

function persistDraft(threadId: string, text: string) {
  try {
    localStorage.setItem(draftStorageKey(threadId), text);
  } catch {
    // private mode — drafts just won't persist
  }
}

/** Forward slashes, no trailing separator: the shape `@mentions` use. */
function normalizePath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

/** Repo-relative path for an absolute one; "" when it is the repo root. */
function repoRelativePath(abs: string, repoRoot: string): string {
  const a = normalizePath(abs);
  const r = normalizePath(repoRoot);
  if (a.toLowerCase() === r.toLowerCase()) return "";
  if (a.toLowerCase().startsWith(`${r.toLowerCase()}/`)) return a.slice(r.length + 1);
  return a;
}

/** True when repoRelativePath() produced a path inside the repo. */
function isRepoRelative(rel: string): boolean {
  if (!rel) return false;
  if (rel.startsWith("..")) return false;
  if (rel.startsWith("/")) return false;
  if (/^[A-Za-z]:\//.test(rel)) return false;
  return true;
}

/** Parent folder of `abs`, clamped to the repo root. */
function parentDirPath(abs: string, repoRoot: string): string {
  const a = normalizePath(abs);
  const r = normalizePath(repoRoot);
  if (a.toLowerCase() === r.toLowerCase()) return r;
  const idx = a.lastIndexOf("/");
  const parent = idx > 0 ? a.slice(0, idx) : a;
  return parent.length >= r.length ? parent : r;
}

/** Insert `token` at `caret`, keeping a separating space and moving the caret. */
function insertAtCaret(
  text: string,
  caret: number,
  token: string,
): { text: string; caret: number } {
  const before = text.slice(0, caret);
  const after = text.slice(caret);
  const needsSpace = before.length > 0 && !/\s$/.test(before) ? " " : "";
  const inserted = `${needsSpace}${token} `;
  return {
    text: `${before}${inserted}${after.replace(/^\s+/, "")}`,
    caret: before.length + inserted.length,
  };
}
/** One subagent of the current turn, rebuilt from `subagent` + child events. */
type LiveSubagent = {
  parentToolUseId: string;
  childSessionId?: string;
  agent?: string;
  title?: string;
  status: "running" | "finished" | "error";
  text: string;
  tools: ToolChip[];
  cost: number;
  tokens: number;
};
type Msg = {
  id: string;
  /** OpenCode message id for a history user message; absent when live. */
  sourceId?: string;
  role: "user" | "assistant";
  segs: Seg[];
  attachments?: FileChip[];
  retryPrompt?: string;
  /** Wall-clock ms of the message, for the time stamp. Absent on old turns. */
  time?: number;
  /** End-of-turn receipt (client-side overlay, see below). */
  summary?: { secs: number; stopped: boolean };
};

let seq = 0;
const nid = () => `m${Date.now()}-${seq++}`;

/** "14:32" for today, "3 nov, 14:32" when the message is from another day. */
function msgTimeLabel(ms: number): string {
  const d = new Date(ms);
  const hm = `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  if (sameDay) return hm;
  return `${d.getDate()} ${["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"][d.getMonth()]}, ${hm}`;
}

/** Bare approval words a user types while a permission banner waits: the
 *  message answers the approvals instead of queuing as a prompt. */
const APPROVE_MESSAGE_RE =
  /^\s*(?:approve\s*all|allow\s*all|approve|allow|aprueba\s*todo|aprobar\s*todo|aprueba|aprobar|s[ií]|yes|ok)[.!\s]*$/i;

// A resumed thread after an abort gets its old context prepended to the new
// user prompt by the server. The context is already shown as its own handoff
// assistant message, so the user bubble should keep only what the user typed.
const HANDOFF_PREFIX =
  "CONTEXTO DE LA SESIÓN ANTERIOR (abortada por el usuario; el thread sigue siendo el mismo):";
const HANDOFF_SEP = "\n\n---\n\n";

function handoffSummaries(messages: HistoryMsg[]): string[] {
  const out: string[] = [];
  for (const m of messages) {
    if (m.role !== "assistant") continue;
    for (const b of m.content ?? []) {
      if (b.type !== "text" || !b.text) continue;
      if (!b.text.startsWith("Historial de la sesión anterior (")) continue;
      const idx = b.text.indexOf("\n\n");
      if (idx >= 0) out.push(b.text.slice(idx + 2));
    }
  }
  return out;
}

function stripHandoffContext(text: string, summaries: string[]): string {
  if (!text.startsWith(HANDOFF_PREFIX)) return text;
  for (const summary of summaries) {
    const head = `${HANDOFF_PREFIX}\n\n${summary}${HANDOFF_SEP}`;
    if (text.startsWith(head)) return text.slice(head.length);
  }
  const rest = text.slice(HANDOFF_PREFIX.length).replace(/^\s+/, "");
  const idx = rest.indexOf(HANDOFF_SEP);
  return idx >= 0 ? rest.slice(idx + HANDOFF_SEP.length) : text;
}

// History blocks → ordered segments. Non-text, non-tool blocks are
// skipped, and so is the harness-injected context dump (e.g.
// <recommended_plugins>) that the agent prepends when a session starts —
// it isn't user chat.
function flatten(
  role: string,
  content: {
    type: string;
    text?: string;
    tool_name?: string;
    tool_input?: unknown;
    tool_use_id?: string;
    subagent?: {
      childSessionId: string;
      agent?: string | null;
      title?: string | null;
      status?: string | null;
    };
    url?: string;
    name?: string;
    mime?: string;
  }[],
): { role: "user" | "assistant"; segs: Seg[]; attachments: FileChip[] } {
  const segs: Seg[] = [];
  const attachments: FileChip[] = [];
  const pushText = (text: string) => {
    const last = segs[segs.length - 1];
    if (last && last.kind === "text") last.text += `\n\n${text}`;
    else segs.push({ kind: "text", text });
  };
  const pushTool = (name: string, input: unknown, extra?: Pick<ToolChip, "id" | "subagent">) => {
    const normalized = normalizeToolChip(name, input);
    const chip: ToolChip = { ...normalized, ...extra };
    const last = segs[segs.length - 1];
    if (last && last.kind === "tools") last.tools.push(chip);
    else segs.push({ kind: "tools", tools: [chip] });
  };
  for (const b of content ?? []) {
    if (
      b.type === "text" &&
      b.text &&
      !b.text.trimStart().startsWith("<recommended_plugins>")
    ) {
      pushText(b.text as string);
    } else if (b.type === "tool_use" && b.tool_name) {
      pushTool(String(b.tool_name), b.tool_input, {
        ...(b.tool_use_id ? { id: b.tool_use_id } : {}),
        ...(b.subagent ? { subagent: b.subagent } : {}),
      });
    } else if ((b.type === "image_url" || b.type === "file") && b.url) {
      attachments.push({
        name: b.name ?? (b.type === "image_url" ? "image" : "attachment"),
        mime: b.mime ?? (b.type === "image_url" ? "image/*" : "application/pdf"),
        url: b.url,
      });
    }
  }
  return { role: role === "user" ? "user" : "assistant", segs, attachments };
}

function errText(e: unknown) {
  if (e instanceof ApiError) return e.message;
  return e instanceof Error ? e.message : "Something went wrong";
}

/** Task rows of an archived message — one per subagent it spawned. */
function subagentsOf(m: Msg): ToolChip[] {
  return m.segs
    .flatMap((s) => (s.kind === "tools" ? s.tools : []))
    .filter((t) => t.subagent?.childSessionId);
}

/** Image previews and PDF chips attached to a message (live or history). */
function MessageAttachments({ files }: { files: FileChip[] }) {
  if (!files.length) return null;
  return (
    <div className="msg-attachments">
      {files.map((f, i) =>
        f.mime.startsWith("image/") ? (
          <figure key={`${f.name}-${i}`} className="msg-attachment image">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.url} alt={f.name} title={f.name} />
          </figure>
        ) : (
          <a
            key={`${f.name}-${i}`}
            className="msg-attachment file"
            href={f.url}
            download={f.name}
            title={`Download ${f.name}`}
          >
            <AnimatedActionIcon icon={FileTextIcon} size={16} aria-hidden="true" />
            <span>{f.name}</span>
          </a>
        ),
      )}
    </div>
  );
}

// Assistant markdown (GFM). Raw HTML is off by default — no XSS surface.
function SubagentCard({
  title,
  agent,
  status,
  text,
  tools,
  cost,
  tokens,
  childSessionId,
  onTranscript,
}: {
  title?: string;
  agent?: string;
  status: "running" | "finished" | "error";
  text?: string;
  tools: ToolChip[];
  cost?: number;
  tokens?: number;
  childSessionId?: string;
  onTranscript?: (sessionId: string) => void;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const [open, setOpen] = useState(true);
  return (
    <div className={`subagent-card ${status}`}>
      <Button
        type="button"
        className="subagent-head"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
      >
        <span className="subagent-dot" aria-hidden="true" />
        <span className="subagent-title">{title || tr("chat.subagent")}</span>
        {agent ? <span className="subagent-agent">{agent}</span> : null}
        <span className="subagent-status">
          {status === "running" ? tr("chat.statusRunning") : status === "error" ? tr("chat.statusFailed") : tr("chat.statusDone")}
        </span>
        <AnimatedActionIcon
          icon={ChevronDownIcon}
          size={12}
          aria-hidden="true"
          className={open ? "act-swap open" : "act-swap"}
        />
      </Button>
      {open && (
        <div className="subagent-body">
          {text?.trim() ? (
            <div className="subagent-text">
              <RichText text={text} />
            </div>
          ) : null}
          {tools.length > 0 && (
            <ul className="subagent-tools">
              {tools.slice(-40).map((t, i) => (
                <li key={`${t.id ?? t.name}-${i}`}>
                  <b>{t.name}</b>
                  <span>{toolSummary(t.input)}</span>
                </li>
              ))}
            </ul>
          )}
          {tools.length > 40 && (
            <p className="subagent-more">+{tools.length - 40} {tr("chat.earlierCallsCount")}</p>
          )}
          <div className="subagent-foot">
            {typeof cost === "number" && cost > 0 ? <span>${cost.toFixed(4)}</span> : null}
            {tokens ? <span>{tokens.toLocaleString()} {tr("chat.tokens")}</span> : null}
            {childSessionId && onTranscript ? (
              <Button
                type="button"
                className="subagent-link"
                onClick={() => onTranscript(childSessionId)}
              >
                  {tr("chat.viewTranscript")}
                </Button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}

function SubagentTranscript({
  title,
  messages,
  loading,
  error,
  onClose,
}: {
  title: string;
  messages: Msg[];
  loading: boolean;
  error: string | null;
  onClose: () => void;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  return (
    <div className="subagent-panel" role="dialog" aria-label={`${tr("chat.transcriptTitle")} ${title}`}>
      <header className="subagent-panel-head">
        <b>{title}</b>
        <Button type="button" className="icon-btn" onClick={onClose} aria-label={`${tr("chat.closeTranscript")}`}>
          <XIcon size={15} aria-hidden="true" />
        </Button>
      </header>
      <div className="subagent-panel-body">
        {loading ? <LoadingState label={tr("chat.loadingTranscriptLabel")} variant="Drive" /> : null}
        {error ? <p className="chat-error">{error}</p> : null}
        {messages.map((m) => (
          <div key={m.id} className={`subagent-msg ${m.role}`}>
            {m.segs.map((s, i) =>
              s.kind === "text" ? (
                <RichText key={i} text={s.text} />
              ) : (
                <ul key={i} className="subagent-tools">
                  {s.tools.map((t, j) => (
                    <li key={j}>
                      <b>{t.name}</b>
                      <span>{toolSummary(t.input)}</span>
                    </li>
                  ))}
                </ul>
              ),
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// One grouped activity row lives in run-summary.tsx (shared with the
// end-of-turn card).

/** Revealed + total chars across a segment list (tools don't count). */
function liveTextLen(segs: Seg[]): number {
  return segs.reduce((n, s) => (s.kind === "text" ? n + s.text.length : n), 0);
}

/** Full prose of a message (copy + retry operate on this). */
function msgText(m: Msg): string {
  return m.segs
    .filter((s) => s.kind === "text")
    .map((s) => s.text)
    .join("\n");
}

/** Slice text segments down to a reveal budget, tools passing through. */
function revealSegs(segs: Seg[], shown: number): Seg[] {
  const out: Seg[] = [];
  let rest = shown;
  for (const s of segs) {
    if (s.kind === "tools") {
      out.push(s);
      continue;
    }
    if (rest <= 0) break;
    const take = s.text.slice(0, rest);
    rest -= take.length;
    if (take) out.push({ kind: "text", text: take });
  }
  return out;
}

// Live chat: history in, SSE turn streaming, approvals inline.
// Talks to the server only through app/lib/api.ts.

// Loading state shaped like the conversation replacing it: user bubbles
// right, assistant lines left. Bars reuse .skel i (shimmer +
// reduced-motion handling) — only the exchange layout lives here.
function ChatSkeleton({ label: _label }: { label: string }) {
  return null;
}

function ConversationEmptySkeleton({ withButton = false }: { withButton?: boolean }) {
  return (
    <div className="skel conversation-empty conversation-empty-skel" role="status" aria-label={t(getLocale(), "chat.loadingConversation")}>
      <i className="conversation-empty-skel-mascot" aria-hidden="true" />
      <div className="conversation-empty-skel-copy" aria-hidden="true">
        <i className="conversation-empty-skel-title" />
        <i className="conversation-empty-skel-description" />
      </div>
      {withButton && <i className="conversation-empty-skel-button" aria-hidden="true" />}
    </div>
  );
}

// Menu entries speak the server's session vocabulary: the first three are
// PermissionMode values sent as-is (and patched onto a running session);
// "plan" is yolo + mode:"plan" (see postChat) and only takes effect on the
// next message, because a running session cannot change mode.
const permissionOptions = [
  { mode: "ask-permissions", label: "Ask before tools", detail: "Approve each tool action.", icon: ShieldCheckIcon },
  { mode: "allow-all-edits", label: "Auto-approve edits", detail: "File edits run without asking; other tools still ask.", icon: PencilIcon },
  { mode: "yolo", label: "Auto-approve all", detail: "Every tool runs without asking.", icon: ZapIcon },
  { mode: "plan", label: "Plan only", detail: "Explore without making edits.", icon: FileTextIcon },
] as const;

const threadPermissionKey = "gitbot-thread-permissions";

/** The bot's own vocabulary ("auto-approve") → the chat's. Mirrors the server's
 *  botPermissionToSession, including its codex case: "ask" is not a thing codex
 *  can do, so those bots run in the workspace-write sandbox. */
function safePermissionMode(mode: string | undefined, agent: string): ChatPermissionMode {
  if (mode === "auto-approve") return "yolo";
  if (mode === "plan") return "plan";
  return agent === "codex" ? "allow-all-edits" : "ask-permissions";
}

function isChatPermissionMode(mode: unknown): mode is ChatPermissionMode {
  return permissionOptions.some((option) => option.mode === mode);
}

type SetupMode = {
  status: string;
  instructions: string;
  retrying: boolean;
  paused: boolean;
  onRetry: () => void;
  onPause: () => void;
};

function SetupIntro({
  botName,
  botColor,
  setup,
  running,
  threadReady,
  awaitingInput,
}: {
  botName: string;
  botColor?: string;
  setup: SetupMode;
  running: boolean;
  threadReady: boolean;
  awaitingInput: boolean;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const failed = setup.status === "failed";
  const paused = setup.paused && !running;
  return (
    <header className={failed || paused ? "setup-gate failed" : "setup-gate"}>
      <div className="setup-gate-status" role="status" aria-live="polite">
        <span aria-hidden="true" />
        {failed || paused
          ? tr("shell.setupPaused")
          : running
            ? tr("setup.statusRunning")
            : awaitingInput
              ? tr("setup.statusAction")
              : tr("setup.statusOnetime")}
      </div>
      <h1>
        {paused
          ? tr("setup.titlePaused")
          : failed
            ? tr("setup.titleAttention")
            : awaitingInput
              ? tr("setup.titleInput")
              : <>{tr("setup.statusRunning")} <BotName color={botColor}>{botName}</BotName></>}
      </h1>
      <p>
        {paused
          ? tr("setup.descPaused")
          : failed
            ? tr("setup.descFailed")
            : awaitingInput
              ? tr("setup.descInput")
              : running
                ? tr("setup.descRunning")
                : tr("setup.descIdle")}
      </p>
      <details className="setup-requirements">
        <summary>{tr("setup.requirements")}</summary>
        <p>{setup.instructions}</p>
      </details>
      {!threadReady && !paused && (
        <Button
          type="button"
          className="btn-secondary btn-compact setup-retry"
          onClick={setup.onRetry}
          disabled={setup.retrying}
        >
          <AnimatedActionIcon icon={RefreshCwIcon} size={14} aria-hidden="true" />
          {setup.retrying ? tr("setup.starting") : tr("setup.tryAgain")}
        </Button>
      )}
    </header>
  );
}

export default function Chat({
  thread,
  botId,
  botName,
  botPermissionMode,
  botAgent,
  botModel,
  botAvatar,
  autoSend,
  onAutoSent,
  onTurnDone,
  onWorkingChange,
  onActivityChange,
  onShare,
  onLearnMorePermissions,
  onOpenBot,
  onNewThread,
  booting,
  setup,
}: {
  thread: ThreadFull | null;
  botId?: string;
  botName: string;
  botPermissionMode?: string;
  botAgent?: string;
  /** OpenCode model of this bot ("provider/model"); gates the clip. */
  botModel?: string;
  botAvatar?: AvatarPref;
  autoSend: string | null;
  onAutoSent: () => void;
  onTurnDone: () => void;
  onWorkingChange?: (working: boolean) => void;
  /** Live activity sentence ("Thinking…", "Running Bash…", null when idle).
   *  Lets the shell show what the bot is doing outside the chat. */
  onActivityChange?: (activity: string | null) => void;
  onShare?: (view?: "options" | "code" | "publish") => void;
  onLearnMorePermissions?: () => void;
  onOpenBot?: () => void;
  onNewThread?: () => void;
  /** True while the app is still loading bots/threads on boot. Shows a
   *  skeleton instead of the empty-thread copy, so the first paint never
   *  flashes placeholder text. Defaults to false (old behavior). */
  booting?: boolean;
  /** Present while this bot is preparing the current machine. Setup uses
   *  the chat transport, but is rendered as activation rather than a thread. */
  setup?: SetupMode;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  // An explicit thread choice wins over the bot's, matching the server.
  const agent = thread?.agent ?? botAgent ?? "claude-code";
  const canRewind = !setup && agent === "opencode";
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [loading, setLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [streaming, setStreaming] = useState(false);
  const [activity, setActivity] = useState<string | null>(null);
  const [subagents, setSubagents] = useState<Record<string, LiveSubagent>>({});
  const subagentsRef = useRef<Record<string, LiveSubagent>>({});
  const [transcript, setTranscript] = useState<{
    title: string;
    messages: Msg[];
    loading: boolean;
    error: string | null;
  } | null>(null);
  const [perms, setPerms] = useState<(PermRequest & { verdict?: boolean })[]>([]);
  const [turnError, setTurnError] = useState<string | null>(null);
  /** Appends a notice to the ones on screen, keeping the ref in step. */
  function pushNotice(text: string) {
    noticesRef.current = [...noticesRef.current, text];
    setNotices(noticesRef.current);
  }

  /** Failover notices for this turn: model A failed, moved to B. Survives the
   *  end-of-turn history swap so the reason stays visible until the next turn. */
  const [notices, setNotices] = useState<string[]>([]);
  /** The notices on screen right now, mirrored in a ref: the thread-switch
   *  effect needs them without waiting for a re-render. */
  const noticesRef = useRef<string[]>([]);
  /** Notices belong to the thread that produced them. One chat's failover
   *  notice used to stay on screen in every other chat, because only a new
   *  turn cleared them. Each thread keeps its own, and gets them back. */
  const noticesByThread = useRef<Record<string, string[]>>({});
  // Single "up next" slot: the server runs one turn per thread (a second
  // POST /chat mid-turn is a 409), so follow-ups sent while streaming wait
  // here and flush when the turn ends. One slot — a newer send replaces it.
  const [queue, setQueue] = useState<string | null>(null);
  const queueRef = useRef<string | null>(null);
  // Steering disabled — kept for reference.
  // Steer: abort the running turn and send this text the moment it ends.
  // const pendingSteer = useRef<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyErrorId, setCopyErrorId] = useState<string | null>(null);
  const [draft, setDraftState] = useState("");
  // setDraft mirrors the text into the per-thread in-memory stash and
  // persists it to localStorage (gitbot:draft:<threadId>) for the
  // current thread.
  function setDraft(text: string) {
    setDraftState(text);
    if (threadRef.current) persistDraft(threadRef.current, text);
  }
  const [attachments, setAttachments] = useState<PendingAttachment[]>([]);
  const attachmentsRef = useRef<PendingAttachment[]>([]);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  // Path picker: attach a file or folder as an `@mention` instead of typing
  // its path. Text-only, so it stays usable while a turn is running.
  const [pathOpen, setPathOpen] = useState(false);
  const [pathDir, setPathDir] = useState<{ path: string; entries: DirEntry[] } | null>(null);
  const [pathScope, setPathScope] = useState<"repo" | "any">("repo");
  const [pathParent, setPathParent] = useState<string | null>(null);
  const [pathJump, setPathJump] = useState("");
  const [pathBusy, setPathBusy] = useState(false);
  const [pathError, setPathError] = useState<string | null>(null);
  const [pathQuery, setPathQuery] = useState("");
  const [pathResults, setPathResults] = useState<{ path: string; name: string }[] | null>(null);
  const pathTimer = useRef<number | null>(null);
  const [capabilities, setCapabilities] = useState<ModelCapabilities | null>(null);
  const [routingGroups, setRoutingGroups] = useState<RoutingGroup[]>([]);
  const [routingIndex, setRoutingIndex] = useState(0);
  const [variant, setVariant] = useState<string | null>(null);
  const [rewindBusy, setRewindBusy] = useState(false);
  // Inline edit of a user message: the bubble becomes an input in place.
  const [editing, setEditing] = useState<{ id: string; sourceId: string; text: string } | null>(null);
  const editBoxRef = useRef<HTMLTextAreaElement | null>(null);
  // A staged OpenCode revert is committed by the next prompt; if the user
  // leaves the thread first, cancel it so history does not silently vanish.
  const pendingRevert = useRef<{ threadId: string } | null>(null);
  const variantRef = useRef<string | null>(null);
  // "Restart this turn with <variant>": set from the reasoning menu while a
  // turn is running; the next finish() relaunches the same prompt.
  const restartTurnRef = useRef<{ prompt: string; attachments: PendingAttachment[] } | null>(null);
  const lastTurnAttachments = useRef<PendingAttachment[]>([]);
  const [mention, setMention] = useState<{
    start: number;
    end: number;
    query: string;
    items: { path: string; name: string }[];
    index: number;
  } | null>(null);
  const mentionTimer = useRef<number | null>(null);
  const [escapeStopArmed, setEscapeStopArmed] = useState(false);
  const [activeMenu, setActiveMenu] = useState<"share" | "more" | "permissions" | "reasoning" | "routing" | null>(null);
  const setShareOpen = useCallback((open: boolean) => setActiveMenu(open ? "share" : null), []);
  const moreButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const permissionButtonRef = useRef<HTMLButtonElement | null>(null);
  const permissionMenuRef = useRef<HTMLDivElement | null>(null);
  const reasoningButtonRef = useRef<HTMLButtonElement | null>(null);
  const reasoningMenuRef = useRef<HTMLDivElement | null>(null);
  const routingButtonRef = useRef<HTMLButtonElement | null>(null);
  const routingMenuRef = useRef<HTMLDivElement | null>(null);
  const permissionModesRef = useRef<Record<string, ChatPermissionMode>>({});
  const [permissionModes, setPermissionModes] = useState<Record<string, ChatPermissionMode>>({});

  const esRef = useRef<EventSource | null>(null);
  const sessionRef = useRef<string | null>(null);
  const liveIdRef = useRef<string | null>(null);
  const liveTextRef = useRef("");
  // True from the moment a turn starts until its end is fully processed
  // (history swapped in, queue flushed). `streaming` alone clears ~300ms
  // earlier, and a send in that window would start a second turn on the
  // same thread — before any session exists for the server to 409.
  const turnActiveRef = useRef(false);
  // Safety net for a stop whose `aborted` event never arrives.
  const stopTimer = useRef<number | null>(null);
  // Progressive reveal: the server emits whole messages, so the live
  // bubble types out at reading pace instead of popping in at once.
  const [live, setLive] = useState<{
    key: number;
    segs: Seg[];
    shown: number;
  } | null>(null);
  // Flat tool log of the running turn. On finish, history replaces the
  // live bubble — and histories that carry no tool records (Codex) would
  // wipe the evidence. These get reattached to the closing reply.
  const pendingTools = useRef<ToolChip[]>([]);
  const liveKey = useRef(0);
  const threadRef = useRef<string | null>(null);
  const lastPrompt = useRef("");
  const scrollRef = useRef<HTMLElement | null>(null);
  const stick = useRef(true);
  // Render mirror of stick: drives the jump-to-latest button.
  const [stuck, setStuck] = useState(true);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const reloadTimer = useRef<number | null>(null);
  const escapeStopTimer = useRef<number | null>(null);
  const escapeStopArmedRef = useRef(false);
  // Rejoin mode: a turn is already running server-side. Text/tool events
  // are replays of painted history, so only approvals (filtered to the
  // still-pending set), status, and terminal events are honored.
  const catchupRef = useRef(false);
  const pendingFilter = useRef<string[] | null>(null);
  // Drafts are per thread: switching stashes, returning restores.
  const drafts = useRef<Record<string, string>>({});
  const draftRef = useRef("");
  // Turn bookkeeping for the end-of-turn card.
  const turnStart = useRef(0);
  const pendingRun = useRef<{ secs: number; stopped: boolean } | null>(null);
  // Client-side overlays: tool records + receipts reattached to history
  // messages, keyed by thread then message index. Server history is
  // append-only, so indices stay valid across refetches; guards skip
  // anything the server already carries (no dupes, idempotent).
  const overlays = useRef<
    Record<string, { index: number; tools: ToolChip[]; summary: { secs: number; stopped: boolean } }[]>
  >({});
  // Expanded activity groups (live turn), keyed by segment + group.
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const scrollEdge = useScrollEdge(scrollRef, thread?.id ?? "no-thread");

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(threadPermissionKey) ?? "{}");
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
      const modes = Object.fromEntries(
        Object.entries(saved)
          // Older builds stored the bot vocabulary here.
          .map(([tid, mode]) => [tid, mode === "auto-approve" ? "yolo" : mode])
          .filter(([, mode]) => isChatPermissionMode(mode)),
      ) as Record<string, ChatPermissionMode>;
      permissionModesRef.current = modes;
      setPermissionModes(modes);
    } catch {}
  }, []);

  useEffect(() => {
    setActiveMenu(null);
  }, [thread?.id]);

  // Focus the inline edit box the moment it appears.
  useEffect(() => {
    if (editing) {
      const box = editBoxRef.current;
      if (box) {
        box.focus();
        box.setSelectionRange(box.value.length, box.value.length);
      }
    }
  }, [editing?.id]);

  useEffect(() => {
    if (!streaming || activeMenu || setup) {
      escapeStopArmedRef.current = false;
      setEscapeStopArmed(false);
      if (escapeStopTimer.current) window.clearTimeout(escapeStopTimer.current);
      return;
    }
    function confirmStop(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.repeat) return;
      event.preventDefault();
      if (escapeStopArmedRef.current) {
        stop();
        return;
      }
      escapeStopArmedRef.current = true;
      setEscapeStopArmed(true);
      if (escapeStopTimer.current) window.clearTimeout(escapeStopTimer.current);
      escapeStopTimer.current = window.setTimeout(() => {
        escapeStopArmedRef.current = false;
        setEscapeStopArmed(false);
      }, 3000);
    }
    document.addEventListener("keydown", confirmStop);
    return () => {
      document.removeEventListener("keydown", confirmStop);
      if (escapeStopTimer.current) window.clearTimeout(escapeStopTimer.current);
    };
  }, [streaming, activeMenu, setup]);

  useEffect(() => {
    if (activeMenu !== "more") return;
    const frame = window.requestAnimationFrame(() => {
      menuRef.current?.querySelector<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)')?.focus();
    });
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      setActiveMenu(null);
      moreButtonRef.current?.focus();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [activeMenu]);

  useEffect(() => {
    if (activeMenu !== "permissions") return;
    const frame = window.requestAnimationFrame(() => {
      permissionMenuRef.current?.querySelector<HTMLButtonElement>('button[aria-checked="true"]')?.focus();
    });
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setActiveMenu(null);
      permissionButtonRef.current?.focus();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [activeMenu]);

  useEffect(() => {
    if (activeMenu !== "routing") return;
    const frame = window.requestAnimationFrame(() => {
      routingMenuRef.current?.querySelector<HTMLButtonElement>('button[aria-checked="true"]')?.focus();
    });
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setActiveMenu(null);
      routingButtonRef.current?.focus();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [activeMenu]);

  useEffect(() => {
    if (activeMenu !== "reasoning") return;
    const frame = window.requestAnimationFrame(() => {
      reasoningMenuRef.current?.querySelector<HTMLButtonElement>('button[aria-checked="true"]')?.focus();
    });
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setActiveMenu(null);
      reasoningButtonRef.current?.focus();
    }
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [activeMenu]);


  function resetBox() {
    if (boxRef.current) boxRef.current.style.height = "auto";
  }

  /** Queued text and composer text combined. `enqueue` clears the composer,
   *  but the user can type again while the turn runs — so both can hold
   *  text, and picking one silently drops the other. The queued message was
   *  typed first, so it leads. */
  function mergeQueued(queued: string | null, typed: string) {
    if (!queued) return typed;
    return typed.trim() ? `${queued}\n\n${typed}` : queued;
  }

  function fitBox() {
    const box = boxRef.current;
    if (box) {
      box.style.height = "auto";
      box.style.height = `${Math.min(box.scrollHeight, 160)}px`;
    }
  }

  function closeStream() {
    esRef.current?.close();
    esRef.current = null;
  }

  function scrollDown() {
    const el = scrollRef.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }

  function scrollToBottomClick() {
    const el = scrollRef.current;
    if (el) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
  }

  const historyCacheRef = useRef<Record<string, Msg[]>>({});

  function loadHistory(tid: string, scroll = true) {
    const cached = historyCacheRef.current[tid];
    if (cached) {
      setMsgs(cached);
      setLoading(false);
      if (scroll) {
        stick.current = true;
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const el = scrollRef.current;
            if (el) el.scrollTop = el.scrollHeight;
          });
        });
      }
    } else {
      setLoading(true);
    }
    setHistoryError(null);
    getMessages(tid)
      .then(({ messages }) => {
        if (threadRef.current !== tid) return;
        const flat = flattenMsgs(messages);
        applyOverlays(tid, flat);
        historyCacheRef.current[tid] = flat;
        setMsgs(flat);
      })
      .catch((e) => {
        if (threadRef.current !== tid) return;
        if (!cached) setHistoryError(errText(e));
      })
      .finally(() => {
        if (threadRef.current !== tid) return;
        setLoading(false);
        if (scroll) {
          stick.current = true;
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              const el = scrollRef.current;
              if (el) el.scrollTop = el.scrollHeight;
            });
          });
        }
      });
  }

  function flattenMsgs(messages: HistoryMsg[]): Msg[] {
    const pushSeg = (list: Seg[], s: Seg) => {
      const tail = list[list.length - 1];
      if (s.kind === "text" && tail?.kind === "text") tail.text += `\n\n${s.text}`;
      else if (s.kind === "tools" && tail?.kind === "tools")
        tail.tools.push(...s.tools);
      else
        list.push(
          s.kind === "text"
            ? { kind: "text", text: s.text }
            : { kind: "tools", tools: [...s.tools] },
        );
    };
    const out: Msg[] = [];
    const summaries = handoffSummaries(messages);
    messages.forEach((m) => {
      const { role, segs, attachments } = flatten(m.role, m.content);
      if (role === "user") {
        for (const s of segs) {
          if (s.kind === "text") s.text = stripHandoffContext(s.text, summaries);
        }
      }
      if (segs.length === 0 && attachments.length === 0) return;
      const prev = out[out.length - 1];
      const target =
        prev && prev.role === role
          ? prev
          : (() => {
              const fresh: Msg = {
                id: `h${out.length}`,
                role,
                segs: [],
                ...(m.id ? { sourceId: m.id } : {}),
                ...(m.time ? { time: m.time } : {}),
              };
              out.push(fresh);
              return fresh;
            })();
      if (attachments.length) target.attachments = [...(target.attachments ?? []), ...attachments];
      for (const s of segs) pushSeg(target.segs, s);
    });
    // Drop whitespace-only text; drop messages left with nothing.
    for (const m of out) {
      m.segs = m.segs.filter(
        (s) => s.kind === "tools" || s.text.trim().length > 0,
      );
    }
    const visible = out.filter((m) => m.segs.length > 0 || (m.attachments?.length ?? 0) > 0);
    visible.forEach((m, i) => {
      if (m.role === "assistant" && visible[i - 1]?.role === "user") {
        m.retryPrompt = msgText(visible[i - 1]);
      }
    });
    return visible;
  }

  // Load history on thread switch; drop any live turn.
  useEffect(() => {
    closeStream();
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    // Stash this thread's draft, restore the next one's. A queued
    // follow-up rides back into the draft — never silently dropped.
    const prevId = threadRef.current;
    if (prevId) {
      const stashed = mergeQueued(queueRef.current, draftRef.current);
      drafts.current[prevId] = stashed;
      persistDraft(prevId, stashed);
      // Stash this thread's notices before we leave it — they belong to it,
      // and no other chat should see them.
      noticesByThread.current[prevId] = noticesRef.current;
    }
    sessionRef.current = null;
    liveIdRef.current = null;
    liveTextRef.current = "";
    turnActiveRef.current = false;
    setPendingAttachments([]);
    setMention(null);
    setAttachError(null);
    if (stopTimer.current) {
      window.clearTimeout(stopTimer.current);
      stopTimer.current = null;
    }
    setLive(null);
    threadRef.current = thread?.id ?? null;
    setMsgs([]);
    setEditing(null);
    setPerms([]);
    setTurnError(null);
    setActivity(null);
    setStreaming(false);
    setOpenGroups({});
    setStuck(true);
    stick.current = true;
    catchupRef.current = false;
    pendingFilter.current = null;
    pendingTools.current = [];
    pendingRun.current = null;
    queueRef.current = null;
    setQueue(null);
    // Steering disabled — kept for reference.
    // pendingSteer.current = null;
    lastPrompt.current = "";
    const nextDraft = thread?.id
      ? (drafts.current[thread.id] ?? loadPersistedDraft(thread.id))
      : "";
    draftRef.current = nextDraft;
    setDraft(nextDraft);
    if (thread?.id && noticesByThread.current[thread.id]) {
      const saved = noticesByThread.current[thread.id];
      noticesRef.current = [...saved];
      setNotices(saved);
    }
    resetBox();
    // Restored drafts need their height back (resetBox collapses to 1 row).
    requestAnimationFrame(() => {
      const box = boxRef.current;
      if (box) {
        box.style.height = "auto";
        box.style.height = `${Math.min(box.scrollHeight, 160)}px`;
      }
    });
    if (!thread) {
      setLoading(false);
      return;
    }
    loadHistory(thread.id, true);
    if (thread?.id && noticesByThread.current[thread.id]) {
      const saved = noticesByThread.current[thread.id];
      noticesRef.current = [...saved];
      setNotices(saved);
    }
    // Rejoin a turn still running server-side (e.g. after a reload).
    if (thread.sdkSessionId) {
      const sid = thread.sdkSessionId;
      const tid = thread.id;
      getSessionStatus(sid)
        .then(({ streaming, turnStartedAt }) => {
          if (!streaming || threadRef.current !== tid) return;
          return getPendingPermissions(sid)
            .catch(() => ({ pending: [] as string[] }))
            .then(({ pending }) => {
              if (threadRef.current !== tid) return;
              pendingFilter.current = pending;
              catchupRef.current = true;
              sessionRef.current = sid;
              turnActiveRef.current = true;
              setStreaming(true);
              setActivity("Thinking…");
              // Keep the elapsed clock honest: the turn began before this
              // chat was (re)opened.
              turnStart.current = turnStartedAt ?? Date.now();
              openStream(sid);
              // The running turn may be in a mode picked earlier (or from
              // another tab); mirror it so the menu and cards tell the truth.
              getSessionConfig(sid)
                .then(({ permissionMode, mode }) => {
                  if (threadRef.current !== tid) return;
                  rememberMode(tid, mode === "plan" ? "plan" : permissionMode);
                })
                .catch(() => {});
            });
        })
        .catch(() => {});
    }
    return () => {
      closeStream();
      if (reloadTimer.current) clearTimeout(reloadTimer.current);
      const staged = pendingRevert.current;
      if (staged) {
        pendingRevert.current = null;
        postUnrevert(staged.threadId).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread?.id]);

  // Setup runs auto-send their opening or continuation prompt once history
  // has settled. Continuations intentionally run in non-empty setup threads.
  // Only ever into the setup thread: the prompt is a setup prompt, and the
  // shell drops it when the bot changes.
  useEffect(() => {
    if (!thread || !autoSend || !setup || loading || streaming) return;
    onAutoSent();
    sendPrompt(autoSend);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [thread?.id, autoSend, loading, streaming, msgs.length]);

  // Report turn activity upward so avatars can react to work.
  useEffect(() => {
    onWorkingChange?.(streaming);
  }, [streaming, onWorkingChange]);

  // Live activity sentence for the shell rail (null = idle).
  useEffect(() => {
    onActivityChange?.(streaming ? activity : null);
  }, [streaming, activity, onActivityChange]);

  // Watchdog: a `done` can go missing (OpenCode closed the turn without the
  // idle event GitBot waits for), leaving "Thinking…" spinning next to a reply
  // that already arrived. The server's store is the source of truth, so ask it
  // and settle locally when it says the turn is over.
  useEffect(() => {
    if (!streaming) return;
    const timer = window.setInterval(() => {
      const sid = sessionRef.current;
      if (!sid) return;
      getSessionStatus(sid)
        .then(({ streaming: live }) => {
          if (live || sessionRef.current !== sid) return;
          finish(true);
        })
        .catch(() => {});
    }, 4000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streaming]);

  // Tab alerts: badged favicon + standout title while hidden.
  // Unverdict permission requests outrank everything — the bot is
  // waiting on the user.
  const awaitingApproval = perms.some((p) => p.verdict === undefined);
  // Notification mute (sound + Windows toast), persisted per browser.
  const [notifyMuted, setNotifyMuted] = useState(() => isMuted());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [cheatSheetOpen, setCheatSheetOpen] = useState(false);
  function toggleNotifyMute() {
    const next = !notifyMuted;
    setNotifyMuted(next);
    setMuted(next);
    // Unmuting is a user gesture: the right moment to ask for toast
    // permission, so the first turn already notifies properly.
    if (!next) void requestNotifyPermission();
  }
  useGlobalShortcuts({
    focusComposer: () => boxRef.current?.focus(),
    promptHistory: () => setHistoryOpen(true),
    copyLastCode: () => {
      const lastAssistant = [...msgs].reverse().find((m) => m.role === "assistant");
      if (!lastAssistant) return;
      const text = msgText(lastAssistant);
      const match = text.match(/```[^\n]*\n([\s\S]*?)```/g);
      if (!match) return;
      const last = match[match.length - 1];
      const code = last.replace(/^```[^\n]*\n/, "").replace(/```$/, "");
      void copyText("shortcut", code);
    },
    cheatSheet: () => setCheatSheetOpen((v) => !v),
    openModelPicker: () => setActiveMenu((m) => m === "routing" ? null : "routing"),
  });

  useStatusFavicon(
    awaitingApproval
      ? "attention"
      : turnError
        ? "error"
        : streaming
          ? "working"
          : "idle",
    botName,
  );

  // Typewriter: reveal the live bubble a few chars at a time. Depend on the
  // total length, not the `live` object: depending on `live` restarts the
  // interval on every tick, which re-renders the whole thread 40 times/second.
  // Reduced motion completes instantly instead of animating.
  const liveTotal = live ? liveTextLen(live.segs) : 0;
  useEffect(() => {
    if (!streaming || !live) return;
    if (liveTotal <= live.shown) return;
    if (
      typeof matchMedia !== "undefined" &&
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setLive((prev) =>
        prev ? { ...prev, shown: liveTotal } : prev,
      );
      return;
    }
    const timer = window.setInterval(() => {
      setLive((prev) =>
        !prev || liveTotal <= prev.shown
          ? prev
          : { ...prev, shown: Math.min(liveTotal, prev.shown + 12) },
      );
    }, 40);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [streaming, liveTotal]);

  function ensureLive(): string {
    if (!liveIdRef.current) {
      liveIdRef.current = nid();
      liveKey.current += 1;
      const key = liveKey.current;
      setLive({ key, segs: [], shown: 0 });
    }
    return liveIdRef.current;
  }

  function appendLiveText(chunk: string) {
    liveTextRef.current += `${liveTextRef.current ? "\n\n" : ""}${chunk}`;
    setLive((prev) => {
      if (!prev) return prev;
      const segs = [...prev.segs];
      const tail = segs[segs.length - 1];
      if (tail && tail.kind === "text") {
        segs[segs.length - 1] = { kind: "text", text: `${tail.text}\n\n${chunk}` };
      } else {
        segs.push({ kind: "text", text: chunk });
      }
      return { ...prev, segs };
    });
  }

  function patchSubagent(id: string, patch: Partial<LiveSubagent>) {
    const prev = subagentsRef.current;
    const cur: LiveSubagent = prev[id] ?? {
      parentToolUseId: id,
      status: "running",
      text: "",
      tools: [],
      cost: 0,
      tokens: 0,
    };
    const next = { ...prev, [id]: { ...cur, ...patch } };
    subagentsRef.current = next;
    setSubagents(next);
  }

  /** Append a child's text or tool call to its card (never to the parent). */
  function appendSubagentText(id: string, chunk: string) {
    const cur = subagentsRef.current[id];
    patchSubagent(id, { text: (cur?.text ? `${cur.text}\n\n` : "") + chunk });
  }

  function appendSubagentTool(id: string, chip: ToolChip) {
    const cur = subagentsRef.current[id];
    patchSubagent(id, { tools: [...(cur?.tools ?? []), chip] });
  }

  async function openTranscript(childSessionId: string, title: string) {
    setTranscript({ title, messages: [], loading: true, error: null });
    try {
      const { messages } = await getSessionHistory(childSessionId, thread?.repoPath);
      const flat: Msg[] = (messages ?? []).map((m, i) => {
        const parsed = flatten(m.role, m.content ?? []);
        return { id: `st-${i}`, role: parsed.role, segs: parsed.segs, attachments: parsed.attachments };
      });
      setTranscript({ title, messages: flat, loading: false, error: null });
    } catch (e) {
      setTranscript({ title, messages: [], loading: false, error: errText(e) });
    }
  }

  function appendLiveTool(rawChip: ToolChip) {
    // Same vocabulary as history: live chips arrive with mixed key shapes
    // ("file_path" vs "path"), and the run card's file chips read `path`.
    const normalized = normalizeToolChip(rawChip.name, rawChip.input);
    const chip: ToolChip = { ...rawChip, ...normalized };
    pendingTools.current.push(chip);
    setLive((prev) => {
      if (!prev) return prev;
      const segs = [...prev.segs];
      const tail = segs[segs.length - 1];
      if (tail && tail.kind === "tools") {
        segs[segs.length - 1] = { kind: "tools", tools: [...tail.tools, chip] };
      } else {
        segs.push({ kind: "tools", tools: [chip] });
      }
      return { ...prev, segs };
    });
  }

  // Reapply this thread's client-side overlays (tool records + receipts
  // for turns whose history carries none). Idempotent: skips messages
  // the server already covers.
  function applyOverlays(tid: string, flat: Msg[]) {
    for (const entry of overlays.current[tid] ?? []) {
      const m = flat[entry.index];
      if (!m || m.role !== "assistant") continue;
      const hasTools = m.segs.some(
        (s) => s.kind === "tools" && s.tools.length > 0,
      );
      if (!hasTools && entry.tools.length > 0) {
        m.segs.push({
          kind: "tools",
          tools: entry.tools.map((t) => ({ ...t })),
        });
      }
      if (!m.summary) m.summary = { ...entry.summary };
    }
  }

  /** A turn just ended: start whatever is waiting in the queue as the next
   *  turn on the same thread. */
  function maybeFlush(tid: string | null) {
    if (!tid || threadRef.current !== tid) return;
    turnActiveRef.current = false;
    // Steering disabled — the queue is the only source of the next turn.
    // const next = pendingSteer.current ?? queueRef.current;
    // pendingSteer.current = null;
    const next = queueRef.current;
    if (queueRef.current) {
      queueRef.current = null;
      setQueue(null);
    }
    if (next) startTurn(next);
  }

  function finish(refetch: boolean, stopped = false) {
    // A restart asked for from the reasoning menu survives the stop: the
    // turn is relaunched with the same prompt once this one is fully closed.
    const restart = stopped ? restartTurnRef.current : null;
    if (restart) restartTurnRef.current = null;
    closeStream();
    if (stopTimer.current) {
      window.clearTimeout(stopTimer.current);
      stopTimer.current = null;
    }
    const tid = threadRef.current;
    setStreaming(false);
    setActivity(null);
    liveIdRef.current = null;
    sessionRef.current = null;
    if (turnStart.current) {
      pendingRun.current = {
        secs: Math.max(1, Math.round((Date.now() - turnStart.current) / 1000)),
        stopped,
      };
      turnStart.current = 0;
    }
    if (refetch && tid) {
      // Complete the reveal instantly, settle the view, then swap in
      // history (identical content — invisible) a beat later.
      setLive((prev) =>
        prev ? { ...prev, shown: liveTextLen(prev.segs) } : prev,
      );
      requestAnimationFrame(scrollDown);
      reloadTimer.current = window.setTimeout(() => {
        if (threadRef.current !== tid) return;
        getMessages(tid)
          .then(({ messages }) => {
            if (threadRef.current !== tid) return;
            const flat = flattenMsgs(messages);
            // Record this turn's evidence for replay: reattached now, and
            // re-applied on every future load of this thread.
            const pending = pendingTools.current;
            const run = pendingRun.current;
            pendingTools.current = [];
            pendingRun.current = null;
            if ((pending.length > 0 || run?.stopped) && run) {
              const idx = flat
                .map((m, i) => ({ m, i }))
                .reverse()
                .find(({ m }) => m.role === "assistant")?.i;
              if (idx != null) {
                const list = overlays.current[tid] ?? [];
                if (!list.some((e) => e.index === idx)) {
                  list.push({
                    index: idx,
                    tools: pending.map((t) => ({ ...t })),
                    summary: { ...run },
                  });
                }
                overlays.current[tid] = list;
              }
            }
            applyOverlays(tid, flat);
            setLive(null);
            setMsgs(flat);
            maybeFlush(tid);
          })
          // History failed to load; the turn is still over, so release the
          // queue rather than leaving the composer parked forever.
          .catch(() => maybeFlush(tid));
      }, 300);
      onTurnDone();
    } else {
      setLive(null);
      requestAnimationFrame(scrollDown);
      maybeFlush(tid);
      onTurnDone();
    }
    if (restart) {
      window.setTimeout(() => {
        if (restartTurnRef.current) return;
        void startTurn(restart.prompt, restart.attachments);
      }, 500);
    }
  }

  function openStream(sid: string) {
    closeStream();
    const es = new EventSource(streamUrl(sid));
    esRef.current = es;
    const data = (ev: Event) => {
      try {
        return JSON.parse((ev as MessageEvent).data ?? "{}");
      } catch {
        return {};
      }
    };
    es.addEventListener("assistant", (ev) => {
      if (catchupRef.current) return;
      const d = data(ev);
      const chunk = String(d.content ?? "");
      const parent = typeof d.parent_tool_use_id === "string" ? d.parent_tool_use_id : undefined;
      if (parent) {
        if (chunk) appendSubagentText(parent, chunk);
        return;
      }
      ensureLive();
      if (chunk) { setActivity("Writing…"); appendLiveText(chunk); }
    });
    es.addEventListener("tool_use", (ev) => {
      if (catchupRef.current) return;
      const d = data(ev);
      const chip: ToolChip = {
        name: String(d.tool_name ?? "tool"),
        input: d.tool_input,
        ...(typeof d.tool_use_id === "string" ? { id: d.tool_use_id } : {}),
      };
      const parent = typeof d.parent_tool_use_id === "string" ? d.parent_tool_use_id : undefined;
      if (parent) {
        appendSubagentTool(parent, chip);
        return;
      }
      ensureLive();
      setActivity(`Running ${d.tool_name || "tool"}…`);
      appendLiveTool(chip);
    });
    // A Task spawned a child session (or it changed state). The card lives
    // under the parent's Task row; child text/tools/usage flow into it.
    es.addEventListener("subagent", (ev) => {
      const d = data(ev);
      const id = typeof d.parentToolUseId === "string" ? d.parentToolUseId : "";
      if (!id) return;
      const phase = String(d.phase ?? "started");
      patchSubagent(id, {
        ...(typeof d.childSessionId === "string" ? { childSessionId: d.childSessionId } : {}),
        ...(typeof d.agent === "string" ? { agent: d.agent } : {}),
        ...(typeof d.title === "string" ? { title: d.title } : {}),
        status: phase === "error" ? "error" : phase === "finished" ? "finished" : "running",
      });
    });
    es.addEventListener("usage", (ev) => {
      const d = data(ev);
      const parent = typeof d.parent_tool_use_id === "string" ? d.parent_tool_use_id : undefined;
      if (!parent) return;
      const cur = subagentsRef.current[parent];
      patchSubagent(parent, {
        cost: (cur?.cost ?? 0) + Number(d.usage?.cost ?? 0),
        tokens: (cur?.tokens ?? 0) + Number(d.usage?.total ?? 0),
      });
    });
    es.addEventListener("status", (ev) => {
      const d = data(ev);
      if (d.status === "thinking") setActivity("Thinking…");
      else if (d.status === "tool") setActivity(`Running ${d.tool_name || "tool"}…`);
      // The provider failed the request and OpenCode is waiting to try it
      // again. Saying so beats a "Thinking…" that never resolves.
      else if (d.status === "retry") setActivity("Retrying…");
      else if (d.status === "tool_summary" && d.summary) setActivity(String(d.summary));
    });
    es.addEventListener("permission_request", (ev) => {
      const d = data(ev);
      if (!d.toolUseID) return;
      // On rejoin, only still-pending approvals are offered again.
      if (catchupRef.current && pendingFilter.current && pendingFilter.current.indexOf(d.toolUseID) === -1) return;
      setPerms((prev) =>
        prev.some((p) => p.toolUseID === d.toolUseID)
          ? prev
          : [...prev, { toolUseID: d.toolUseID, toolName: String(d.toolName ?? "tool"), input: d.input }],
      );
      setActivity("Waiting for your approval…");
    });
    // The agent reported a problem (provider refused, bad model, a connection
    // retry). Not terminal on its own, so the reason is kept only until the
    // turn ends: `done` clears it, `error` replaces it with the real cause.
    es.addEventListener("agent_error", (ev) => {
      if (catchupRef.current) return;
      setTurnError(String(data(ev).message ?? "The agent reported an error"));
    });
    // A routing group moved to its next model. Keep the reason on screen: the
    // turn continues, so there is no error banner, and the failed model's
    // message itself is an empty assistant turn that history drops.
    es.addEventListener("agent_failover", (ev) => {
      if (catchupRef.current) return;
      const d = data(ev);
      const from = String(d.from ?? "model");
      const to = String(d.to ?? "next model");
      const detail = String(d.detail || d.reason || "error");
      if (typeof d.index === "number") setRoutingIndex(d.index);
      pushNotice(`${from} falló: ${detail} → saltando a ${to}`);
    });
    es.addEventListener("agent_failover_exhausted", (ev) => {
      if (catchupRef.current) return;
      const d = data(ev);
      const name = String(d.name ?? d.group ?? "routing group");
      const detail = String(d.detail || d.reason || "no models left");
      pushNotice(`${name} agotado: ${detail}`);
    });
    es.addEventListener("aborted", () => {
      setMsgs((prev) => [
        ...prev,
        { id: nid(), role: "assistant", segs: [{ kind: "text", text: setup ? "_Setup paused._" : "_Stopped._" }] },
      ]);
      setTurnError(null);
      catchupRef.current = false;
      pendingFilter.current = null;
      finish(true, true);
    });
    es.addEventListener("done", () => {
      setTurnError(null);
      catchupRef.current = false;
      pendingFilter.current = null;
      // A setup run's verdict is recorded server-side from the agent's own
      // reply (sub-agent output excluded); onTurnDone refetches the bot.
      finish(true);
    });
    es.addEventListener("error", (ev) => {
      const me = ev as MessageEvent;
      if (me.data) {
        setTurnError(String(data(ev).message ?? "Stream error"));
        catchupRef.current = false;
        pendingFilter.current = null;
        finish(true);
      } else if (es.readyState === EventSource.CLOSED) {
        setTurnError("Connection lost");
        catchupRef.current = false;
        pendingFilter.current = null;
        finish(false);
      } else {
        setActivity("Reconnecting…");
      }
    });
  }

  function setPendingAttachments(next: PendingAttachment[]) {
    attachmentsRef.current = next;
    setAttachments(next);
  }

  // Before the provider list loads, offer the clip (degrade to the server's
  // rejection). Once it says "no images and no PDFs", remove the affordance.
  const clipAllowed =
    agent === "opencode" &&
    !(capabilities?.known && capabilities.image === false && capabilities.pdf === false);

  async function addFiles(list: FileList | File[] | null) {
    const files = Array.from(list ?? []);
    if (!files.length) return;
    if (streaming || turnActiveRef.current) {
      setAttachError("Wait for this turn to finish, then attach files.");
      return;
    }
    const room = MAX_ATTACHMENTS - attachmentsRef.current.length;
    if (room <= 0) {
      setAttachError(`Up to ${MAX_ATTACHMENTS} attachments per message.`);
      return;
    }
    const errors: string[] = [];
    const accepted: PendingAttachment[] = [];
    for (const file of files.slice(0, room)) {
      const kind = attachmentKindFor(file);
      if (!kind) {
        errors.push(`${file.name}: only images and PDFs attach. Use @ to reference code files.`);
        continue;
      }
      if (capabilities?.known) {
        if (kind === "image" && capabilities.image === false) {
          errors.push(`${file.name}: this model does not accept images.`);
          continue;
        }
        if (kind === "pdf" && capabilities.pdf === false) {
          errors.push(`${file.name}: this model does not accept PDFs.`);
          continue;
        }
      }
      if (file.size > ATTACHMENT_MAX_BYTES) {
        errors.push(`${file.name}: ${formatBytes(file.size)} exceeds the ${formatBytes(ATTACHMENT_MAX_BYTES)} limit.`);
        continue;
      }
      try {
        accepted.push({
          id: attachmentId(),
          kind,
          name: file.name,
          mime: file.type || mimeForFilename(file.name),
          size: file.size,
          dataUrl: await readFileAsDataUrl(file),
        });
      } catch {
        errors.push(`${file.name}: could not be read.`);
      }
    }
    if (files.length > room) errors.push(`Only ${MAX_ATTACHMENTS} attachments per message.`);
    if (accepted.length) setPendingAttachments([...attachmentsRef.current, ...accepted]);
    setAttachError(errors.length ? errors.join(" ") : null);
  }

  function removeAttachment(id: string) {
    setPendingAttachments(attachmentsRef.current.filter((a) => a.id !== id));
    setAttachError(null);
  }

  /** Recompute the active `@token` from the textarea after typing or moving. */
  function refreshMention() {
    const box = boxRef.current;
    if (!box || !thread) {
      setMention(null);
      return;
    }
    const found = mentionQueryAt(box.value, box.selectionStart ?? 0);
    if (!found) {
      setMention(null);
      return;
    }
    setMention((prev) =>
      prev && prev.start === found.start && prev.query === found.query
        ? prev
        : { ...found, items: [], index: 0 },
    );
  }

  function pickMention(item: { path: string }) {
    if (!mention) return;
    const current = boxRef.current?.value ?? draftRef.current;
    const next = applyMention(current, mention.start, mention.end, item.path);
    setDraft(next.text);
    draftRef.current = next.text;
    if (threadRef.current) drafts.current[threadRef.current] = next.text;
    setMention(null);
    requestAnimationFrame(() => {
      const box = boxRef.current;
      if (box) {
        box.focus();
        box.setSelectionRange(next.caret, next.caret);
        fitBox();
      }
    });
  }

  // ---- Path picker: attach a file or folder as an @mention -------------

  async function loadPathDir(target?: string, scope: "repo" | "any" = pathScope) {
    if (!thread) {
      setLoading(false);
      return;
    }
    setPathBusy(true);
    setPathError(null);
    try {
      const dir = target ?? thread.repoPath;
      if (scope === "repo") {
        const { entries } = await listDir(thread.repoPath, dir);
        setPathDir({ path: dir, entries });
        setPathParent(parentDirPath(dir, thread.repoPath));
      } else {
        const res = await browseEntries(dir);
        setPathDir({ path: res.path, entries: res.entries });
        setPathParent(res.parent);
      }
    } catch (err: any) {
      setPathDir(null);
      setPathParent(null);
      setPathError(err?.message ?? "Could not list this folder.");
    } finally {
      setPathBusy(false);
    }
  }

  function openPathPicker() {
    if (!thread) {
      setLoading(false);
      return;
    }
    setPathOpen(true);
    setPathScope("repo");
    setPathQuery("");
    setPathResults(null);
    setPathJump("");
    setMention(null);
    void loadPathDir(thread.repoPath, "repo");
  }

  function closePathPicker() {
    setPathOpen(false);
    setPathQuery("");
    setPathResults(null);
    setPathJump("");
    setPathError(null);
  }

  /** Repo mode browses inside the thread's folder; "any" roams the disk. */
  function switchPathScope(next: "repo" | "any") {
    if (!thread || next === pathScope) return;
    setPathScope(next);
    setPathQuery("");
    setPathResults(null);
    const start = next === "any" ? (pathDir?.path ?? thread.repoPath) : thread.repoPath;
    setPathJump(next === "any" ? start : "");
    void loadPathDir(start, next);
  }

  /** Put `@repo/relative/path` (inside) or `` `D:/abs/path` `` (outside) in the
   *  composer. Nothing is uploaded: the agent reads the path itself. */
  function insertPathReference(absPath: string, isDir: boolean) {
    if (!thread) {
      setLoading(false);
      return;
    }
    const rel = repoRelativePath(absPath, thread.repoPath);
    if (!rel) {
      setPathError("Pick something inside this repository.");
      return;
    }
    const inside = isRepoRelative(rel);
    const suffix = isDir ? "/" : "";
    const token = inside ? `@${rel}${suffix}` : `\`${rel}${suffix}\``;
    const box = boxRef.current;
    const current = box?.value ?? draftRef.current;
    const caret = box?.selectionStart ?? current.length;
    const active = mentionQueryAt(current, caret);
    let next: { text: string; caret: number };
    if (active) {
      const before = current.slice(0, active.start);
      const after = current.slice(active.end);
      const inserted = `${token} `;
      next = {
        text: `${before}${inserted}${after.replace(/^\s+/, "")}`,
        caret: before.length + inserted.length,
      };
    } else {
      next = insertAtCaret(current, caret, token);
    }

    setDraft(next.text);
    draftRef.current = next.text;
    if (threadRef.current) drafts.current[threadRef.current] = next.text;
    closePathPicker();
    requestAnimationFrame(() => {
      const el = boxRef.current;
      if (el) {
        el.focus();
        el.setSelectionRange(next.caret, next.caret);
        fitBox();
      }
    });
  }

  // Search files for the open `@token` (debounced).
  useEffect(() => {
    if (!mention || !thread) return;
    const q = mention.query;
    const repoPath = thread.repoPath;
    if (mentionTimer.current) window.clearTimeout(mentionTimer.current);
    mentionTimer.current = window.setTimeout(() => {
      mentionTimer.current = null;
      searchFiles(repoPath, q)
        .then(({ files }) => {
          setMention((prev) =>
            prev && prev.query === q ? { ...prev, items: files, index: 0 } : prev,
          );
        })
        .catch(() => {
          setMention((prev) => (prev && prev.query === q ? { ...prev, items: [] } : prev));
        });
    }, 140);
    return () => {
      if (mentionTimer.current) window.clearTimeout(mentionTimer.current);
      mentionTimer.current = null;
    };
  }, [mention?.query, thread?.id]);

  // Path picker search (debounced): fuzzy file names inside the repo.
  useEffect(() => {
    if (!pathOpen || !thread || pathScope !== "repo") return;
    const q = pathQuery.trim();
    if (q.length < 2) {
      setPathResults(null);
      return;
    }
    if (pathTimer.current) window.clearTimeout(pathTimer.current);
    pathTimer.current = window.setTimeout(() => {
      pathTimer.current = null;
      searchFiles(thread.repoPath, q)
        .then(({ files }) => setPathResults(files))
        .catch(() => setPathResults([]));
    }, 140);
    return () => {
      if (pathTimer.current) window.clearTimeout(pathTimer.current);
      pathTimer.current = null;
    };
  }, [pathQuery, pathOpen, pathScope, thread?.id]);

  // A routing group hides the real model behind "group:<id>". Resolve the
  // active entry so the badge, capabilities and reasoning menu agree with what
  // the server will actually call.
  const routingGroupId = botModel?.startsWith("group:") ? botModel.slice("group:".length) : null;
  const routingModelKey = routingGroupId ? `${routingGroupId}:${botModel}` : botModel ?? "";
  const routingGroup = routingGroupId
    ? routingGroups.find((group) => group.id === routingGroupId)
    : undefined;
  const safeRoutingIndex = routingGroup
    ? Math.min(Math.max(0, routingIndex), routingGroup.models.length - 1)
    : 0;
  const activeModel = routingGroup ? routingGroup.models[safeRoutingIndex] : botModel;

  useEffect(() => {
    if (!routingGroupId) return;
    let cancelled = false;
    getRoutingGroups().then(
      ({ groups }) => {
        if (!cancelled) setRoutingGroups(groups);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [routingModelKey, thread?.id]);

  useEffect(() => {
    // Mirror the server's groupStartIndex: a thread's saved index only counts
    // for the group it was saved against. After the bot's model edit points at
    // a different group (or no group), the badge starts at entry 0, not at a
    // stale index from the previous group.
    setRoutingIndex(
      thread?.routing && routingGroupId && thread.routing.groupId === routingGroupId
        ? thread.routing.index
        : 0,
    );
  }, [thread?.id, thread?.routing?.groupId, thread?.routing?.index, routingGroupId]);

  // The clip is only honest for OpenCode + a model that declares vision/PDF.
  useEffect(() => {
    setCapabilities(null);
    if (agent !== "opencode" || !activeModel) return;
    let cancelled = false;
    getModelCapabilities(activeModel)
      .then((caps) => {
        if (!cancelled) setCapabilities(caps);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [agent, activeModel]);

  // Reasoning is per message: keep the ref in sync for the very next
  // startTurn, even before React re-renders.
  function chooseVariant(next: string | null) {
    variantRef.current = next;
    setVariant(next);
  }

  /** Pick a group entry on the badge: applies from the NEXT message on. The
   *  running turn keeps the model the server already resolved (its in-memory
   *  routing), so changing mid-turn is safe and needs no confirmation. */
  function chooseRouting(index: number) {
    setRoutingIndex(index);
    if (!thread || !routingGroupId) return;
    patchThread(thread.id, { routing: { groupId: routingGroupId, index } }).catch(() => {
      // The local badge already moved; a failed save only means the next
      // message starts at the thread's last saved entry (or 0).
      pushNotice("No se pudo guardar el modelo elegido");
    });
  }

  // The composer never locks: sending mid-turn parks the message in the
  // queue (flushed by finish()), sending while idle starts a turn.
  async function sendPrompt(prompt: string) {
    const pending = attachmentsRef.current;
    if (!thread || (!prompt.trim() && pending.length === 0)) return;
    // A bare "approve"/"aprueba todo" while the bot waits on approvals
    // answers them instead of queuing as a prompt — otherwise the message
    // parks in the queue, nothing approves, and the turn hangs forever.
    const waiting = perms.filter((p) => p.verdict === undefined);
    if (waiting.length && streaming && APPROVE_MESSAGE_RE.test(prompt)) {
      for (const p of waiting) answerPerm(p, true);
      setDraft("");
      draftRef.current = "";
      resetBox();
      return;
    }
    if (waiting.length && streaming) {
      // Anything else typed while an approval waits would silently queue
      // behind a turn that cannot finish until the user answers.
      setAttachError("El bot espera tu aprobación — respondé con los botones o escribí «approve».");
      return;
    }
    if (streaming || turnActiveRef.current) {
      // Queued messages are text-only; keeping the files here would silently
      // drop them on flush. Ask for the next message instead.
      if (pending.length) {
        setAttachError("Wait for this turn to finish, then send the files.");
        return;
      }
      enqueue(prompt.trim());
      return;
    }
    startTurn(prompt, pending);
  }

  function enqueue(text: string) {
    queueRef.current = text;
    setQueue(text);
    setDraft("");
    draftRef.current = "";
    if (threadRef.current) drafts.current[threadRef.current] = "";
    resetBox();
    stick.current = true;
    requestAnimationFrame(scrollDown);
  }

  async function beginEdit(m: Msg) {
    if (!thread || !m.sourceId || !canRewind || streaming || turnActiveRef.current || rewindBusy) return;
    // No confirm: staging a revert is undoable (cancelEdit calls postUnrevert)
    // and nothing is cut until the edited message is actually sent.
    setRewindBusy(true);
    try {
      await postRevert(thread.id, m.sourceId);
      pendingRevert.current = { threadId: thread.id };
      setEditing({ id: m.id, sourceId: m.sourceId, text: msgText(m) });
    } catch (e) {
      setTurnError(errText(e));
    } finally {
      setRewindBusy(false);
    }
  }

  async function rewindTo(m: Msg) {
    if (!thread || !m.sourceId || !canRewind || streaming || turnActiveRef.current || rewindBusy) return;
    if (!window.confirm(
      locale === "es"
        ? "¿Retroceder a este mensaje? Él y todo lo posterior se eliminarán al enviar tu siguiente mensaje. Los cambios de archivos posteriores también se revertirán."
        : "Rewind to this message? It and everything after it will be removed when you send your next message. File changes made after it will also be rolled back.",
    )) return;
    setRewindBusy(true);
    try {
      await postRevert(thread.id, m.sourceId);
      pendingRevert.current = { threadId: thread.id };
      setMsgs((prev) => {
        const index = prev.findIndex((x) => x.role === "user" && x.sourceId === m.sourceId);
        return index >= 0 ? prev.slice(0, index) : prev;
      });
      stick.current = true;
      requestAnimationFrame(() => {
        scrollDown();
        boxRef.current?.focus();
      });
    } catch (e) {
      setTurnError(errText(e));
    } finally {
      setRewindBusy(false);
    }
  }

  /** Cancel the inline edit and drop the staged revert. */
  function cancelEdit() {
    const target = editing;
    setEditing(null);
    if (target && pendingRevert.current?.threadId === thread?.id) {
      pendingRevert.current = null;
      if (thread) postUnrevert(thread.id).catch(() => {});
    }
  }

  /** Commit the inline edit: cut the tail, then send the new text. */
  async function sendEdit() {
    if (!editing || !thread) return;
    const text = editing.text;
    const targetId = editing.id;
    setEditing(null);
    setMsgs((prev) => {
      const index = prev.findIndex((x) => x.id === targetId);
      return index >= 0 ? prev.slice(0, index) : prev;
    });
    await startTurn(text);
  }

  async function startTurn(prompt: string, pending: PendingAttachment[] = []) {
    // No streaming check: callers own that (sendPrompt enqueues mid-turn,
    // maybeFlush only runs once the previous turn fully ended).
    if (!thread || (!prompt.trim() && pending.length === 0)) return;
    // This prompt commits a staged rewind; the thread-switch cleanup must not
    // cancel it after the fact.
    if (pendingRevert.current?.threadId === thread.id) pendingRevert.current = null;
    lastPrompt.current = prompt;
    lastTurnAttachments.current = pending;
    catchupRef.current = false;
    pendingFilter.current = null;
    setDraft("");
    draftRef.current = "";
    setPendingAttachments([]);
    setMention(null);
    setAttachError(null);
    if (threadRef.current) drafts.current[threadRef.current] = "";
    setTurnError(null);
    // A new turn in this thread starts with a clean notice board; any notices
    // that belonged here were already stashed if we switched threads away.
    noticesRef.current = [];
    setNotices([]);
    setPerms([]);
    subagentsRef.current = {};
    setSubagents({});
    setOpenGroups({});
    pendingTools.current = [];
    pendingRun.current = null;
    liveTextRef.current = "";
    turnStart.current = Date.now();
    turnActiveRef.current = true;
    const optimistic: FileChip[] = pending.map((a) => ({ name: a.name, mime: a.mime, url: a.dataUrl }));
    setMsgs((prev) => [
      ...prev,
      {
        id: nid(),
        role: "user",
        time: Date.now(),
        segs: prompt.trim() ? [{ kind: "text", text: prompt }] : [],
        ...(optimistic.length ? { attachments: optimistic } : {}),
      },
    ]);
    setStreaming(true);
    setActivity("Thinking…");
    stick.current = true;
    requestAnimationFrame(scrollDown);
    try {
      const chatAttachments: ChatAttachment[] = pending.map((a) => ({
        kind: "image",
        name: a.name,
        mime: a.mime,
        dataUrl: a.dataUrl,
      }));
      const { sessionId } = await postChat(
        thread.id,
        prompt,
        permissionModesRef.current[thread.id] ?? safePermissionMode(botPermissionMode, agent),
        chatAttachments.length ? chatAttachments : undefined,
        variantRef.current,
      );
      if (threadRef.current !== thread.id) return;
      sessionRef.current = sessionId;
      openStream(sessionId);
    } catch (e) {
      if (threadRef.current !== thread.id) return;
      turnActiveRef.current = false;
      setStreaming(false);
      setActivity(null);
      setTurnError(errText(e));
    }
  }

  function abortCurrent() {
    const sid = sessionRef.current;
    if (sid) postAbort(sid).catch(() => {});
    // The `aborted` event finishes the turn; safety net below. Keyed to
    // this stream so a stale timer can never close a later turn's stream.
    const es = esRef.current;
    if (stopTimer.current) window.clearTimeout(stopTimer.current);
    stopTimer.current = window.setTimeout(() => {
      stopTimer.current = null;
      if (es && esRef.current === es) {
        setTurnError("Stop timed out — stream closed");
        finish(true);
      }
    }, 8000);
  }

  function stop() {
    escapeStopArmedRef.current = false;
    setEscapeStopArmed(false);
    if (escapeStopTimer.current) window.clearTimeout(escapeStopTimer.current);
    // Halting means halting: a queued follow-up rides back into the draft
    // instead of firing the moment the turn dies.
    const q = queueRef.current;
    if (q) {
      queueRef.current = null;
      setQueue(null);
      // Steering disabled — kept for reference.
      // pendingSteer.current = null;
      restoreToDraft(q);
    }
    setup?.onPause();
    abortCurrent();
  }

  /** Move queued text back into the composer, keeping whatever is already
   *  typed there. */
  function restoreToDraft(q: string) {
    const merged = mergeQueued(q, draftRef.current);
    setDraft(merged);
    draftRef.current = merged;
    if (threadRef.current) drafts.current[threadRef.current] = merged;
    fitBox();
  }

  // Steering disabled — kept for reference.
  // /** Steer: abort this turn and send the queued message the moment it ends.
  //  *  Falls back to staying queued if the turn hasn't reached the server. */
  // function steerNow() {
  //   const q = queueRef.current;
  //   if (!q || !thread) return;
  //   if (!sessionRef.current && !esRef.current) return;
  //   queueRef.current = null;
  //   setQueue(null);
  //   pendingSteer.current = q;
  //   abortCurrent();
  // }

  /** Drop the queued message back into the composer for editing. */
  function editQueue() {
    const q = queueRef.current;
    queueRef.current = null;
    setQueue(null);
    if (!q) return;
    restoreToDraft(q);
    boxRef.current?.focus({ preventScroll: true });
  }

  /** Discard the queued message entirely. */
  function discardQueue() {
    queueRef.current = null;
    setQueue(null);
  }

  async function copyText(id: string, text: string) {
    // The async Clipboard API needs a secure context AND document focus; over
    // plain HTTP on a LAN IP (or a momentarily unfocused window) it is
    // undefined or rejects. The textarea+execCommand fallback covers both.
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.top = "-1000px";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch {
        ok = false;
      }
    }
    setCopiedId(ok ? id : null);
    setCopyErrorId(ok ? null : id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
      setCopyErrorId((prev) => (prev === id ? null : prev));
    }, 1500);
  }

  function answerPerm(p: PermRequest, approved: boolean) {
    const sid = sessionRef.current;
    if (!sid) return;
    postPermission(sid, p.toolUseID, approved)
      .then(() =>
        setPerms((prev) =>
          prev.map((x) => (x.toolUseID === p.toolUseID ? { ...x, verdict: approved } : x)),
        ),
      )
      .catch((e) => setTurnError(errText(e)));
  }

  /** Remember the thread's chosen mode; the bot's own default = no entry. */
  function rememberMode(tid: string, mode: ChatPermissionMode) {
    const next = { ...permissionModesRef.current };
    if (mode === safePermissionMode(botPermissionMode, agent)) delete next[tid];
    else next[tid] = mode;
    permissionModesRef.current = next;
    setPermissionModes(next);
    try { localStorage.setItem(threadPermissionKey, JSON.stringify(next)); } catch {}
  }

  /** Switch permission mode. Between turns it rides along on the next
   *  /chat; mid-turn the server applies it at once and resolves any waiting
   *  approvals the new mode covers — re-read the pending set to mirror that.
   *  "plan" cannot be applied to a running session, so it only stores. */
  function changeMode(mode: ChatPermissionMode) {
    if (!thread) {
      setLoading(false);
      return;
    }
    const tid = thread.id;
    const before = permissionModesRef.current[tid] ?? safePermissionMode(botPermissionMode, agent);
    rememberMode(tid, mode);
    const sid = sessionRef.current;
    if (!sid || mode === "plan") return;
    patchPermissionMode(sid, mode)
      .then(() => getPendingPermissions(sid))
      .then(({ pending }) => {
        if (threadRef.current !== tid) return;
        setPerms((prev) =>
          prev.map((x) =>
            x.verdict === undefined && pending.indexOf(x.toolUseID) === -1 ? { ...x, verdict: true } : x,
          ),
        );
      })
      .catch((e) => {
        if (threadRef.current !== tid) return;
        rememberMode(tid, before);
        setTurnError(errText(e));
      });
  }

  const visibleMsgs = setup
    ? msgs.filter((message) => {
        if (message.role !== "user") return true;
        const text = msgText(message).trim();
        return !text.startsWith("[GitBot setup run]");
      })
    : msgs;
  const latestAssistant = [...msgs].reverse().find((message) => message.role === "assistant");
  const setupAwaitingInput = !!setup && (
    readSetupNeedsInput(liveTextRef.current) ||
    (!!latestAssistant && readSetupNeedsInput(msgText(latestAssistant)))
  );
  const showThreadEmpty = !loading && visibleMsgs.length === 0 && !historyError && !setup;
  const permissionMode = thread
    ? permissionModes[thread.id] ?? safePermissionMode(botPermissionMode, agent)
    : safePermissionMode(botPermissionMode, agent);
  const agentPermissionOptions = useMemo(() => {
    const keyMap: Record<string, { label: MessageKey; detail: MessageKey }> = {
      "ask-permissions": { label: "chat.permAskLabel", detail: "chat.permAskDetail" },
      "allow-all-edits": { label: "chat.permEditsLabel", detail: "chat.permEditsDetail" },
      yolo: { label: "chat.permAllLabel", detail: "chat.permAllDetail" },
      plan: { label: "chat.permPlanLabel", detail: "chat.permPlanDetail" },
    };
    const codexMap: Record<string, { label: MessageKey; detail: MessageKey }> = {
      "ask-permissions": { label: "chat.codexReadonly", detail: "chat.codexReadonlyDetail" },
      "allow-all-edits": { label: "chat.codexEdit", detail: "chat.codexEditDetail" },
      yolo: { label: "chat.codexFull", detail: "chat.codexFullDetail" },
      plan: { label: "chat.permPlanLabel", detail: "chat.permPlanDetail" },
    };
    return permissionOptions.map((option) => {
      const keys = agent === "codex" ? codexMap[option.mode] : keyMap[option.mode];
      return { ...option, label: tr(keys.label), detail: tr(keys.detail) };
    });
  }, [agent, locale]);
  const permissionOption = agentPermissionOptions.find((option) => option.mode === permissionMode)!;
  useMascotPointerFollow({
    group: botId,
    enabled: !!botId && !setup && (!thread || showThreadEmpty),
  });

  const toolbar = (onShare || onOpenBot || onNewThread) && (
    <div className="chat-toolbar" aria-label={tr("chat.chatActions")}>
      {variant ? (
        <Reasoning.Variant variant={variant} className="chat-variant-badge" title={tr("chat.reasoning")} />
      ) : null}
      {onShare && <ShareDropdown open={activeMenu === "share"} onOpenChange={setShareOpen} onShare={onShare} />}
      {(onOpenBot || onNewThread) && (
        <div className="chat-toolbar-action">
          <Button
            ref={moreButtonRef}
            type="button"
            className={`icon-btn${activeMenu === "more" ? " is-active" : ""}`}
            onClick={() => setActiveMenu((menu) => menu === "more" ? null : "more")}
            aria-label={tr("chat.moreOptions")}
            aria-expanded={activeMenu === "more"}
            aria-haspopup="menu"
            aria-controls="chat-more-menu"
            data-tip={tr("queue.moreOptions")}
          >
            <AnimatedActionIcon icon={EllipsisIcon} size={18} aria-hidden="true" />
          </Button>
          {activeMenu === "more" && (
            <div ref={menuRef} id="chat-more-menu" className="chat-options-menu" role="menu" aria-label={tr("chat.chatOptions")} onKeyDown={moveMenuFocus}>
              {onOpenBot && (
                <Button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onOpenBot(); }}>
                  <AnimatedActionIcon icon={UserIcon} size={15} aria-hidden="true" />
                  <span className="chat-menu-label">{tr("chat.viewBotProfile")}</span>
                </Button>
              )}
              {onNewThread && (
                <Button type="button" role="menuitem" onClick={() => { setActiveMenu(null); onNewThread(); }}>
                  <AnimatedActionIcon icon={MessageSquarePlusIcon} size={15} aria-hidden="true" />
                  <span className="chat-menu-label">{tr("shell.newConversation")}</span>
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {activeMenu === "more" && (
        <Button type="button" className="menu-scrim" onClick={() => setActiveMenu(null)} aria-label={tr("shell.closeMenu")} tabIndex={-1} />
      )}
    </div>
  );

  if (!thread) {
    return (
      <main className="chat" aria-label={tr(setup ? "chat.botSetup" : "chat.chat")}>
        {toolbar}
        <section className={setup ? "chat-body setup-chat-body" : "chat-body"}>
          {setup && (
            <SetupIntro
              botName={botName}
              botColor={botAvatar?.color}
              setup={setup}
              running={false}
              threadReady={false}
              awaitingInput={false}
            />
          )}
          {booting || setup ? (
            setup ? <ChatSkeleton label={tr("chat.preparingSetup")} /> : <ConversationEmptySkeleton withButton={!!onNewThread} />
          ) : (
            <div className="conversation-empty">
              {botAvatar && (
                <div
                  className="conversation-empty-mascot"
                  data-bot-follow={botId}
                >
                  <BotFace
                    mascot={botAvatar.mascot}
                    color={botAvatar.color}
                    size={144}
                    follow
                  />
                </div>
              )}
              <div className="conversation-empty-copy">
                <h1>{tr("chat.startConversation")}</h1>
                <p>{tr("chat.startConversationDesc")} <BotName color={botAvatar?.color}>{botName}</BotName> {tr("chat.startConversationDescTail")}</p>
              </div>
              {onNewThread && (
                <Button type="button" className="btn-primary" onClick={onNewThread}>
                  <AnimatedActionIcon icon={MessageSquarePlusIcon} size={16} aria-hidden="true" />
                  {tr("shell.newConversation")}
                </Button>
              )}
            </div>
          )}
        </section>
      </main>
    );
  }

  const jumpLatest = !stuck && (
    <Button
      type="button"
      className="jump-latest"
      onClick={() => {
        const el = scrollRef.current;
        el?.scrollTo({
          top: el.scrollHeight,
          behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        });
      }}
      aria-label={tr("chat.jumpToLatest")}
      data-tip={tr("chat.jumpToLatest")}
      data-tip-pos="above"
    >
      <AnimatedActionIcon icon={ArrowDownIcon} size={15} aria-hidden="true" />
      {tr("chat.latest")}
    </Button>
  );

  return (
    <main className="chat" aria-label={setup ? "Bot setup" : "Chat"}>
      {toolbar}
      <div className={`chat-scroll-edge chat-scroll-edge-top${scrollEdge === "top" ? " is-visible" : ""}`} aria-hidden="true" />
      <section
        className={setup ? "chat-body setup-chat-body" : "chat-body"}
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          const pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 96;
          stick.current = pinned;
          setStuck(pinned);
        }}
      >
        {setup && (
          <SetupIntro
            botName={botName}
            botColor={botAvatar?.color}
            setup={setup}
            running={streaming}
            threadReady
            awaitingInput={setupAwaitingInput}
          />
        )}
        {historyError && (
          <p className="chat-error">
            {historyError}{" "}
            <Button type="button" onClick={() => thread && loadHistory(thread.id)}>
              {tr("shell.retry")}
            </Button>
          </p>
        )}
        {!loading &&
          (() => {
            let lastDay = "";
            const fmt = new Intl.DateTimeFormat(locale === "es" ? "es" : "en", { month: "short", day: "numeric" });
            return visibleMsgs.map((m) => {
              let sep: React.ReactElement | null = null;
              if (m.time != null) {
                const d = new Date(m.time);
                const dayKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
                if (dayKey !== lastDay) {
                  lastDay = dayKey;
                  const now = new Date();
                  const today = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
                  const yesterday = new Date(now.getTime() - 86400000);
                  const yKey = `${yesterday.getFullYear()}-${yesterday.getMonth()}-${yesterday.getDate()}`;
                  let kind: "today" | "yesterday" | "date";
                  let label: string;
                  if (dayKey === today) { kind = "today"; label = tr("chat.dayToday"); }
                  else if (dayKey === yKey) { kind = "yesterday"; label = tr("chat.dayYesterday"); }
                  else { kind = "date"; label = fmt.format(d); }
                  sep = <DaySeparator key={`day-${dayKey}`} day={dayKey} label={label} kind={kind} />;
                }
              } else if (lastDay === "" && m === visibleMsgs[0]) {
                lastDay = "none";
                sep = <DaySeparator key="day-none" day="" label={tr("chat.noDate")} kind="none" />;
              }
              return (
                <Fragment key={m.id}>
                  {sep}
                  <article
              className={`${m.role === "user" ? "bubble user" : "bubble assistant"}${m.id.startsWith("m") ? " msg-in" : ""}`}
            >
              {m.attachments?.length ? <MessageAttachments files={m.attachments} /> : null}
              {editing && editing.id === m.id ? (
                <div className="edit-inline">
                  <textarea
                    ref={editBoxRef}
                    value={editing.text}
                    rows={Math.max(2, editing.text.split("\n").length)}
                    onChange={(e) => setEditing({ ...editing, text: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        void sendEdit();
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        cancelEdit();
                      }
                    }}
                     aria-label={tr("chat.editMessage")}
                   />
                   <div className="edit-inline-acts">
                     <Button type="button" className="btn-primary btn-compact" onClick={() => void sendEdit()}>
                       {tr("chat.send")}
                     </Button>
                     <Button type="button" className="btn-ghost btn-compact" onClick={cancelEdit}>
                       {tr("thread.cancel")}
                     </Button>
                  </div>
                </div>
              ) : (
                m.segs.map((s, si) =>
                  s.kind === "text" ? (
                    <RichText key={si} botColor={botAvatar?.color} text={setup && m.role === "assistant" ? presentSetupText(s.text) : s.text} />
                  ) : null,
                )
              )}
              {m.role === "assistant" &&
                subagentsOf(m).map((t, i) => (
                  <SubagentCard
                    key={t.id ?? `${t.name}-${i}`}
                    title={t.subagent?.title ?? undefined}
                    agent={t.subagent?.agent ?? undefined}
                    status={t.subagent?.status === "error" ? "error" : "finished"}
                    tools={[]}
                    childSessionId={t.subagent?.childSessionId}
                    onTranscript={(sid) => openTranscript(sid, t.subagent?.title || "Subagent")}
                  />
                ))}
              {m.role === "assistant" &&
                m.segs.some((s) => s.kind === "tools" && s.tools.length > 0) && (
                  <RunSummary
                    tools={m.segs.flatMap((s) => s.kind === "tools" ? s.tools : [])}
                    secs={m.summary?.secs}
                    stopped={m.summary?.stopped}
                    repoPath={thread?.repoPath}
                  />
                )}
              {m.role === "assistant" && m.summary?.stopped && (
                <StoppedRun
                  secs={m.summary.secs}
                  onRetry={m.retryPrompt ? () => sendPrompt(m.retryPrompt!) : undefined}
                  onDiscard={discardQueue}
                />
              )}
              {m.role === "assistant" && m.id.startsWith("h") && (
                <span className="msg-acts">
                  <Button
                    type="button"
                    className="icon-btn"
                    onClick={() => copyText(m.id, setup ? presentSetupText(msgText(m)) : msgText(m))}
                    aria-label={copyErrorId === m.id ? tr("chat.copyFailed") : copiedId === m.id ? tr("chat.copiedReply") : tr("chat.copyReply")}
                    data-tip={copyErrorId === m.id ? tr("chat.copyFailed") : tr("chat.copyReply")}
                  >
                    {copiedId === m.id ? (
                      <AnimatedActionIcon icon={CheckIcon} size={15} aria-hidden="true" />
                    ) : (
                      <AnimatedActionIcon icon={CopyIcon} size={15} aria-hidden="true" />
                    )}
                  </Button>
                  {copyErrorId === m.id && <span className="copy-reply-error" role="status">{tr("chat.copyFailedReply")}</span>}
                  {m.retryPrompt && (
                    <Button
                      type="button"
                      className="icon-btn"
                      onClick={() => sendPrompt(m.retryPrompt!)}
                      aria-label={tr("chat.tryAgain")}
                      data-tip={tr("chat.tryAgain")}
                    >
                      <AnimatedActionIcon icon={RefreshCwIcon} size={15} aria-hidden="true" />
                    </Button>
                  )}
                </span>
              )}
              {m.role === "user" && (msgText(m).trim() || m.sourceId) && (
                <span className="msg-acts user-acts">
                  {msgText(m).trim() && (
                    <Button
                      type="button"
                      className="icon-btn"
                      onClick={() => copyText(m.id, msgText(m))}
                      aria-label={copyErrorId === m.id ? tr("chat.copyFailed") : copiedId === m.id ? tr("chat.copiedMessage") : tr("chat.copyMessage")}
                      data-tip={copiedId === m.id ? tr("chat.copied") : tr("chat.copyMessage")}
                    >
                      {copiedId === m.id ? (
                        <AnimatedActionIcon icon={CheckIcon} size={15} aria-hidden="true" />
                      ) : (
                        <AnimatedActionIcon icon={CopyIcon} size={15} aria-hidden="true" />
                      )}
                    </Button>
                  )}
                  {copyErrorId === m.id && (
                    <span className="copy-reply-error" role="status">{tr("chat.copyFailedMessage")}</span>
                  )}
                  {m.sourceId && canRewind && !streaming && editing?.id !== m.id && (
                    <>
                      <Button
                        type="button"
                        className="icon-btn"
                        onClick={() => void beginEdit(m)}
                        disabled={rewindBusy}
                        aria-label={tr("chat.editThisMessage")}
                        data-tip={tr("chat.editRewind")}
                      >
                        <AnimatedActionIcon icon={PencilIcon} size={15} aria-hidden="true" />
                      </Button>
                      <Button
                        type="button"
                        className="icon-btn"
                        onClick={() => void rewindTo(m)}
                        disabled={rewindBusy}
                        aria-label={tr("chat.rewindToMessage")}
                        data-tip={tr("chat.rewindHere")}
                      >
                        <AnimatedActionIcon icon={HistoryIcon} size={15} aria-hidden="true" />
                      </Button>
                    </>
                  )}
                </span>
              )}
              {m.time != null && (
                <time className="msg-time" data-slot="msg-time" dateTime={new Date(m.time).toISOString()}>
                  {msgTimeLabel(m.time)}
                </time>
              )}
            </article>
                </Fragment>
              );
            });
          })()}
        {live && (liveTextLen(live.segs) > 0 || streaming) && (
          <article key={live.key} className="bubble assistant msg-in live-bubble">
            {revealSegs(live.segs, live.shown).map((s, si) =>
              s.kind === "text" ? (
                <RichText key={`t${si}`} botColor={botAvatar?.color} text={setup ? presentSetupText(s.text) : s.text} />
              ) : (
                <Fragment key={`g${si}`}>
                  {groupTools(s.tools).map((g, gi) => {
                    const key = `l${si}-${gi}`;
                    return (
                      <ActionRow
                        key={key}
                        group={g}
                        open={!!openGroups[key]}
                        onToggle={() =>
                          setOpenGroups((prev) => ({ ...prev, [key]: !prev[key] }))
                        }
                      />
                    );
                  })}
                </Fragment>
              ),
            )}
            {Object.values(subagents).map((s) => (
              <SubagentCard
                key={s.parentToolUseId}
                title={s.title}
                agent={s.agent}
                status={s.status}
                text={s.text}
                tools={s.tools}
                cost={s.cost}
                tokens={s.tokens}
                childSessionId={s.childSessionId}
                onTranscript={(sid) => openTranscript(sid, s.title || s.agent || "Subagent")}
              />
            ))}
          </article>
        )}
        {transcript && (
          <SubagentTranscript
            title={transcript.title}
            messages={transcript.messages}
            loading={transcript.loading}
            error={transcript.error}
            onClose={() => setTranscript(null)}
          />
        )}
        {loading && (thread.messageCount === 0 && !setup
          ? <ConversationEmptySkeleton />
          : <ChatSkeleton label={tr("chat.loadingHistory")} />)}
        {showThreadEmpty && (
          <div className="conversation-empty" data-bot-follow={botId}>
            {botAvatar && (
              <div className="conversation-empty-mascot">
                <BotFace
                  mascot={botAvatar.mascot}
                  color={botAvatar.color}
                  size={144}
                  follow
                />
              </div>
            )}
            <div className="conversation-empty-copy">
              <h1>{tr("chat.startConversation")}</h1>
              <p>{tr("chat.startConversationDesc2")} <BotName color={botAvatar?.color}>{botName}</BotName> {tr("chat.startConversationDescTail")}</p>
            </div>
          </div>
        )}
        {perms.map((p, pi) =>
          p.verdict === undefined ? (
            pi === perms.findIndex((x) => x.verdict === undefined) ? (
              <PlanApprovalCard
                key={p.toolUseID}
                title={`${tr("chat.allowTool")} ${p.toolName}?`}
                description={JSON.stringify(p.input, null, 2)}
                onApprove={() => answerPerm(p, true)}
                onDeny={() => answerPerm(p, false)}
                onApproveAll={() => {
                  answerPerm(p, true);
                  changeMode("yolo");
                }}
              />
            ) : null
          ) : (
            <p key={p.toolUseID} className="perm-note">
              {(p.verdict ? `${tr("chat.allowed")} ` : `${tr("chat.denied")} `) + p.toolName}
            </p>
          ),
        )}
        {notices.map((notice, i) => (
          <div key={`notice-${i}`} className="chat-notice">
            ⚠ {notice}
          </div>
        ))}
        {turnError && (
          <div className="chat-notice">
            ⚠ {turnError}{" "}
            {lastPrompt.current && !streaming && (
              <Button type="button" onClick={() => sendPrompt(lastPrompt.current)}>
                {tr("shell.retry")}
              </Button>
            )}
          </div>
        )}
        <Reasoning streaming={streaming} variant={variant} turnStart={turnStart.current} activity={activity} />
      </section>
      <div className={`chat-scroll-edge chat-scroll-edge-bottom${scrollEdge === "bottom" ? " is-visible" : ""}`} aria-hidden="true" />
      {cheatSheetOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={tr("chat.keyboardShortcuts")}
          className="perm-card"
          style={{ position: "fixed", inset: 0, zIndex: 9999, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.6)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setCheatSheetOpen(false); }}
        >
          <div className="md" style={{ background: "var(--gb-surface,#111)", borderRadius: 10, padding: "1.25rem 1.5rem", minWidth: 320, maxWidth: 480 }}>
            <b style={{ display: "block", marginBottom: "0.75rem" }}>{tr("chat.keyboardShortcuts")}</b>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "0.85em" }}>
              <tbody>
                {(Object.keys(SHORTCUTS) as ShortcutId[]).map((id) => (
                  <tr key={id}>
                    <td style={{ padding: "0.25rem 0.5rem 0.25rem 0", color: "var(--gb-text-muted,#9c9c9c)" }}>{SHORTCUTS[id].label}</td>
                    <td style={{ padding: "0.25rem 0", textAlign: "right" }}><code>{formatShortcut(id)}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div style={{ marginTop: "1rem", textAlign: "right" }}>
              <Button type="button" className="btn-secondary btn-compact" onClick={() => setCheatSheetOpen(false)}>{tr("topbar.close")}</Button>
            </div>
          </div>
        </div>
      )}
      {historyOpen && (
        <PromptHistoryOverlay
          open={historyOpen}
          prompts={msgs
            .filter((m) => m.role === "user")
            .map((m) => ({ id: m.id, text: msgText(m) }))}
          onJump={(id) => {
            const target = msgs.find((m) => m.id === id);
            if (target) void beginEdit(target);
            setHistoryOpen(false);
          }}
          onClose={() => setHistoryOpen(false)}
        />
      )}
      {setup && streaming ? (
        <div className="composer setup-resume-composer">
          {jumpLatest}
          <div className="setup-resume-card" role="status">
            <span>
              <b>{tr("chat.setupInProgress")}</b>
              <small>{tr("chat.setupInProgressDesc")}</small>
            </span>
            <Button
              type="button"
              className="btn-secondary btn-compact"
              onClick={stop}
            >
              <AnimatedActionIcon icon={CircleStopIcon} size={14} aria-hidden="true" />
              {tr("chat.stopSetup")}
            </Button>
          </div>
        </div>
      ) : setup && !setupAwaitingInput ? (
        <div className="composer setup-resume-composer">
          {jumpLatest}
          <div className="setup-resume-card" role="status">
            <span>
              <b>{tr(setup.paused ? "shell.setupPending" : autoSend ? "setup.starting" : "chat.setupIncomplete")}</b>
              <small>
                {setup.paused
                  ? tr("chat.setupUnlock")
                  : autoSend
                    ? tr("chat.setupPreparing")
                    : tr("chat.setupContinue")}
              </small>
            </span>
            <Button
              type="button"
              className="btn-primary btn-compact"
              onClick={setup.onRetry}
              disabled={setup.retrying}
            >
              <AnimatedActionIcon icon={RefreshCwIcon} size={14} aria-hidden="true" />
              {setup.retrying ? tr("chat.resuming") : tr("chat.resumeSetup")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="composer-dock">
          <div style={{ display: "flex", justifyContent: "flex-end", padding: "0 var(--space-6)" }}>
            <Context.Root
              threadId={thread?.id ?? null}
              sessionId={sessionRef.current}
              agent={thread?.agent ?? "opencode"}
              streaming={streaming}
            >
              <Context.Trigger />
              <Context.Content />
            </Context.Root>
          </div>
          <form
            className="composer"
            onSubmit={(e) => {
              e.preventDefault();
              sendPrompt(draft);
              resetBox();
            }}
          >
            {jumpLatest}
            <QueueTray
            text={queue}
            /* Steering disabled — kept for reference. */
            /* onSteer={steerNow} */
            onEdit={editQueue}
            onDiscard={discardQueue}
          />
          <div
            className={`composer-pill${dragOver ? " is-dragover" : ""}`}
            onDragOver={(e) => {
              if (!clipAllowed) return;
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
            }}
            onDrop={(e) => {
              if (!clipAllowed) return;
              e.preventDefault();
              setDragOver(false);
              void addFiles(e.dataTransfer.files);
            }}
          >
            {attachments.length > 0 && (
              <div className="composer-attachments" aria-label={tr("chat.attachments")}>
                {attachments.map((a) => (
                  <span key={a.id} className={`composer-attachment ${a.kind}`}>
                    {a.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.dataUrl} alt="" />
                    ) : (
                      <AnimatedActionIcon icon={FileTextIcon} size={14} aria-hidden="true" />
                    )}
                    <span className="composer-attachment-copy">
                      <strong>{a.name}</strong>
                      <small>{formatBytes(a.size)}</small>
                    </span>
                    <Button
                      type="button"
                      className="composer-attachment-remove"
                      onClick={() => removeAttachment(a.id)}
                      aria-label={`${tr("chat.remove")} ${a.name}`}
                    >
                      <AnimatedActionIcon icon={XIcon} size={12} aria-hidden="true" />
                    </Button>
                  </span>
                ))}
              </div>
            )}
            {pathOpen && (
              <>
                <Button
                  type="button"
                  className="menu-scrim"
                  aria-label={tr("chat.closePathPicker")}
                  tabIndex={-1}
                  onClick={closePathPicker}
                />
                <div className="composer-path" role="dialog" aria-label={tr("chat.attachFileFolder")}>
                  <header className="composer-path-head">
                    <AnimatedActionIcon icon={FolderIcon} size={14} aria-hidden="true" />
                    <span className="composer-path-crumbs" title={pathDir?.path}>
                      {pathScope === "any"
                        ? pathDir?.path ?? tr("chat.loading")
                        : pathDir
                          ? repoRelativePath(pathDir.path, thread?.repoPath ?? "") ||
                            (thread?.repoPath ?? "").split(/[\\/]/).filter(Boolean).pop() ||
                            "Repository"
                          : tr("chat.loading")}
                    </span>
                    <Button
                      type="button"
                      className="composer-path-scope"
                      onClick={() => switchPathScope(pathScope === "repo" ? "any" : "repo")}
                      data-tip={
                        pathScope === "repo"
                          ? tr("chat.browseOutside")
                          : tr("chat.backToRepo")
                      }
                      data-tip-pos="above"
                    >
                      {pathScope === "repo" ? tr("chat.outsideRepo") : tr("chat.backRepo")}
                    </Button>
                    <Button
                      type="button"
                      className="composer-path-close"
                      onClick={closePathPicker}
                      aria-label={tr("topbar.close")}
                    >
                      <AnimatedActionIcon icon={XIcon} size={12} aria-hidden="true" />
                    </Button>
                  </header>
                  {pathScope === "any" ? (
                    <Input
                      className="composer-path-search"
                      value={pathJump}
                      onChange={(e) => setPathJump(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          const target = pathJump.trim();
                          if (target) void loadPathDir(target, "any");
                        }
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          closePathPicker();
                        }
                      }}
                      placeholder={tr("chat.absPathPlaceholder")}
                      spellCheck={false}
                      autoFocus
                    />
                  ) : (
                    <Input
                      className="composer-path-search"
                      value={pathQuery}
                      onChange={(e) => setPathQuery(e.target.value)}
                      placeholder={tr("chat.searchFilesPlaceholder")}
                      autoFocus
                      onKeyDown={(e) => {
                        if (e.key === "Escape") {
                          e.stopPropagation();
                          closePathPicker();
                        }
                      }}
                    />
                  )}
                  <div className="composer-path-list">
                    {pathError && <p className="composer-path-empty">{pathError}</p>}
                    {pathBusy && <p className="composer-path-empty">{tr("chat.loading")}</p>}
                    {!pathBusy && pathScope === "repo" && pathQuery.trim().length >= 2
                      ? pathResults === null
                        ? null
                        : pathResults.length === 0
                          ? <p className="composer-path-empty">{tr("chat.noFilesMatch")}</p>
                          : pathResults.map((f) => (
                              <Button
                                key={f.path}
                                type="button"
                                className="composer-path-row"
                                onClick={() => insertPathReference(f.path, false)}
                              >
                                <AnimatedActionIcon icon={FileTextIcon} size={14} aria-hidden="true" />
                                <span>{f.name}</span>
                                <small>{repoRelativePath(f.path, thread?.repoPath ?? "")}</small>
                              </Button>
                            ))
                      : !pathBusy && pathDir
                        ? (
                          <>
                            {pathParent ? (
                              <Button
                                type="button"
                                className="composer-path-row"
                                onClick={() => void loadPathDir(pathParent, pathScope)}
                              >
                                <AnimatedActionIcon icon={FolderIcon} size={14} aria-hidden="true" />
                                <span>..</span>
                                <small>{tr("chat.upOneFolder")}</small>
                              </Button>
                            ) : null}
                            <Button
                              type="button"
                              className="composer-path-row folder-ref"
                              onClick={() => insertPathReference(pathDir.path, true)}
                            >
                              <AnimatedActionIcon icon={FolderIcon} size={14} aria-hidden="true" />
                              <span>{tr("chat.attachFolder")}</span>
                              <small>
                                {pathScope === "any"
                                  ? pathDir.path
                                  : `@${repoRelativePath(pathDir.path, thread?.repoPath ?? "") || "."}`}
                              </small>
                            </Button>
                            {pathDir.entries.map((entry) =>
                              entry.type === "directory" ? (
                                <Button
                                  key={entry.path}
                                  type="button"
                                  className="composer-path-row"
                                  onClick={() => void loadPathDir(entry.path, pathScope)}
                                >
                                  <AnimatedActionIcon icon={FolderIcon} size={14} aria-hidden="true" />
                                  <span>{entry.name}</span>
                                  <small>{tr("chat.folder")}</small>
                                </Button>
                              ) : (
                                <Button
                                  key={entry.path}
                                  type="button"
                                  className="composer-path-row"
                                  onClick={() => insertPathReference(entry.path, false)}
                                >
                                  <AnimatedActionIcon icon={FileTextIcon} size={14} aria-hidden="true" />
                                  <span>{entry.name}</span>
                                  <small>{formatBytes(entry.size ?? 0)}</small>
                                </Button>
                              ),
                            )}
                          </>
                        )
                        : null}
                  </div>
                </div>
              </>
            )}
            {mention && mention.items.length > 0 && (
              <div className="composer-mention" role="listbox" aria-label={tr("chat.filesInRepo")}>
                {mention.items.map((item, i) => (
                  <Button
                    key={item.path}
                    type="button"
                    role="option"
                    aria-selected={i === mention.index}
                    className={i === mention.index ? "is-active" : undefined}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pickMention(item)}
                  >
                    <AnimatedActionIcon icon={FileTextIcon} size={14} aria-hidden="true" />
                    <span>{item.name}</span>
                    <small>{item.path}</small>
                  </Button>
                ))}
              </div>
            )}
            <textarea
              ref={boxRef}
              value={draft}
              rows={1}
              onChange={(e) => {
                setDraft(e.target.value);
                draftRef.current = e.target.value;
                if (threadRef.current) drafts.current[threadRef.current] = e.target.value;
                e.target.style.height = "auto";
                e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
                refreshMention();
              }}
              onClick={refreshMention}
              onBlur={() => window.setTimeout(() => setMention(null), 120)}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files ?? []);
                if (files.length) {
                  e.preventDefault();
                  void addFiles(files);
                }
              }}
              onKeyDown={(e) => {
                if (mention && mention.items.length > 0) {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setMention((m) => m ? { ...m, index: (m.index + 1) % m.items.length } : m);
                    return;
                  }
                  if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setMention((m) => m ? { ...m, index: (m.index - 1 + m.items.length) % m.items.length } : m);
                    return;
                  }
                  if (e.key === "Enter" || e.key === "Tab") {
                    e.preventDefault();
                    pickMention(mention.items[mention.index]);
                    return;
                  }
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setMention(null);
                    return;
                  }
                }
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  sendPrompt(draft);
                  resetBox();
                  return;
                }
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendPrompt(draft);
                  resetBox();
                }
              }}
              placeholder={
                setup
                  ? streaming
                    ? (locale === "es" ? "Agrega información de configuración…" : "Add setup information…")
                    : (locale === "es" ? "Responde si la configuración te necesita…" : "Reply if setup needs you…")
                  : attachments.length
                    ? (locale === "es" ? "Agrega una nota sobre estos archivos…" : "Add a note about these files…")
                    : streaming
                      ? (locale === "es" ? "Agrega una pregunta posterior…" : "Add a follow-up…")
                      : `${locale === "es" ? "Pregunta a" : "Ask"} ${botName}…`
              }
              aria-label={tr(setup ? "chat.setupResponse" : "chat.message")}
            />
            <div className="composer-controls">
            <Button
              type="button"
              className="icon-btn"
              onClick={() => setHistoryOpen(true)}
              title={`${tr("chat.promptHistory")} (${formatShortcut("promptHistory")})`}
              aria-label={tr("chat.openPromptHistory")}
              disabled={!canRewind}
            >
              <AnimatedActionIcon icon={HistoryIcon} size={16} aria-hidden="true" />
            </Button>
            <Button
              type="button"
              className={`composer-notify-toggle${notifyMuted ? " is-muted" : ""}`}
              onClick={toggleNotifyMute}
              title={tr(notifyMuted ? "chat.notificationsMuted" : "chat.notificationsActive")}
              aria-label={tr(notifyMuted ? "chat.enableNotifications" : "chat.muteNotifications")}
              aria-pressed={!notifyMuted}
            >
              <AnimatedActionIcon icon={notifyMuted ? BellOffIcon : BellIcon} size={16} />
            </Button>
            <div className="composer-routing">
              {(() => {
                const hasRoutingModels = Boolean(routingGroup && routingGroup.models.length > 0);
                const modelLabel = hasRoutingModels
                  ? activeModel?.split("/").pop() ?? ""
                  : activeModel && !activeModel.startsWith("group:")
                    ? activeModel.split("/").pop() ?? activeModel
                    : "Sin modelos asignados";
                const badgeTitle = hasRoutingModels
                  ? `${routingGroup!.name} · ${activeModel} (${formatShortcut("openModelPicker")})`
                  : activeModel && !activeModel.startsWith("group:")
                    ? `${activeModel} (${formatShortcut("openModelPicker")})`
                    : "Sin modelos asignados en el grupo de routing";
                return (
                  <>
                    <Button
                      ref={routingButtonRef}
                      type="button"
                      className={`composer-routing-badge${activeMenu === "routing" ? " is-active" : ""}`}
                      onClick={() => {
                        if (!hasRoutingModels) return;
                        setActiveMenu((menu) => menu === "routing" ? null : "routing");
                      }}
                      disabled={!hasRoutingModels}
                      title={badgeTitle}
                      aria-label={`${tr("chat.model")}: ${modelLabel}`}
                      aria-expanded={hasRoutingModels ? activeMenu === "routing" : false}
                      aria-haspopup={hasRoutingModels ? "menu" : undefined}
                      aria-controls={hasRoutingModels ? "chat-routing-menu" : undefined}
                    >
                      <span className="composer-routing-icon" aria-hidden="true" style={{ display: "inline-flex", alignItems: "center", opacity: 0.9 }}>
                        {providerIcon(activeModel && !activeModel.startsWith("group:") ? activeModel : "", 14)}
                      </span>
                      <span className="composer-routing-model">
                        {modelLabel}
                      </span>
                      {hasRoutingModels && (
                        <b>
                          {safeRoutingIndex + 1}/{routingGroup!.models.length}
                        </b>
                      )}
                      {hasRoutingModels && (
                        <AnimatedActionIcon icon={ChevronDownIcon} size={12} aria-hidden="true" />
                      )}
                    </Button>
                    {hasRoutingModels && activeMenu === "routing" && <>
                      <ModelPickerPopover
                        models={routingGroup!.models.map((m) => ({ id: m, label: m.split("/").pop() ?? m }))}
                        value={activeModel ?? ""}
                        open={activeMenu === "routing"}
                        onClose={() => setActiveMenu(null)}
                        onSelect={(id) => {
                          const idx = routingGroup!.models.indexOf(id);
                          if (idx !== -1) {
                            chooseRouting(idx);
                            setActiveMenu(null);
                            routingButtonRef.current?.focus();
                          }
                        }}
                      />
                      <Button type="button" className="menu-scrim" onClick={() => setActiveMenu(null)} aria-label={tr("chat.closeModelMenu")} tabIndex={-1} />
                    </>}
                  </>
                );
              })()}
            </div>
            <div className="composer-permissions">
              <Button
                ref={permissionButtonRef}
                type="button"
                className={`composer-permission-trigger${activeMenu === "permissions" ? " is-active" : ""}`}
                onClick={() => setActiveMenu((menu) => menu === "permissions" ? null : "permissions")}
                aria-label={`${tr("chat.permissions")}: ${permissionOption.label}`}
                title={permissionOption.label}
                aria-expanded={activeMenu === "permissions"}
                aria-haspopup="menu"
                aria-controls="chat-permission-menu"
              >
                <AnimatedActionIcon icon={permissionOption.icon} size={16} />
                <span className="composer-trigger-label">{permissionOption.label}</span>
                <AnimatedActionIcon icon={ChevronDownIcon} size={13} />
              </Button>
              {activeMenu === "permissions" && <>
                <div ref={permissionMenuRef} id="chat-permission-menu" className="composer-permission-menu" role="menu" aria-label={tr("chat.permissions")} onKeyDown={moveMenuFocus}>
                  <div className="composer-permission-menu-title">
                    <span>{tr("chat.permissions")}</span>
                    {onLearnMorePermissions && <Button type="button" role="menuitem" className="composer-permission-learn-more" onClick={() => {
                      setActiveMenu(null);
                      permissionButtonRef.current?.focus();
                      onLearnMorePermissions();
                    }}>{tr("chat.learnMore")}</Button>}
                  </div>
                  {agentPermissionOptions.map((option) => (
                    <Button
                      key={option.mode}
                      type="button"
                      role="menuitemradio"
                      aria-checked={permissionMode === option.mode}
                      onClick={() => {
                        changeMode(option.mode);
                        setActiveMenu(null);
                        permissionButtonRef.current?.focus();
                      }}
                    >
                      <AnimatedActionIcon icon={option.icon} size={17} />
                      <span className="composer-permission-option-copy"><strong>{option.label}</strong><small>{option.detail}</small></span>
                      {permissionMode === option.mode && <AnimatedActionIcon icon={CheckIcon} size={15} />}
                    </Button>
                  ))}
                  <p>
                    {tr(streaming ? "chat.permAppliesRunning" : "chat.permAppliesNext")}
                  </p>
                </div>
                <Button type="button" className="menu-scrim" onClick={() => setActiveMenu(null)} aria-label={tr("chat.closePermissions")} tabIndex={-1} />
              </>}
            </div>
            {capabilities?.variants?.length ? (
              <div className="composer-reasoning">
                <Button
                  ref={reasoningButtonRef}
                  type="button"
                  className={`composer-permission-trigger${activeMenu === "reasoning" ? " is-active" : ""}`}
                  onClick={() => setActiveMenu((menu) => menu === "reasoning" ? null : "reasoning")}
                  aria-label={`${tr("chat.reasoning")}: ${variant ?? "default"}`}
                  title={variant ? `${tr("chat.thinking")} ${variant}` : tr("chat.thinkingAuto")}
                  aria-expanded={activeMenu === "reasoning"}
                  aria-haspopup="menu"
                  aria-controls="chat-reasoning-menu"
                >
                  <AnimatedActionIcon icon={ZapIcon} size={16} />
                  <Reasoning.Variant variant={variant} className="composer-trigger-label" />
                  <AnimatedActionIcon icon={ChevronDownIcon} size={13} />
                </Button>
                {activeMenu === "reasoning" && <>
                  <div
                    ref={reasoningMenuRef}
                    id="chat-reasoning-menu"
                    className="composer-permission-menu composer-reasoning-menu"
                    role="menu"
                    aria-label={tr("chat.reasoning")}
                    onKeyDown={moveMenuFocus}
                  >
                    <div className="composer-permission-menu-title">
                      <span>{tr("chat.reasoning")}</span>
                      <span className="composer-reasoning-model">
                        {routingGroup
                          ? `${activeModel?.split("/").pop()} · ${safeRoutingIndex + 1}/${routingGroup.models.length}`
                          : botModel?.split("/").pop()}
                      </span>
                    </div>
                    {[null, ...capabilities.variants].map((level) => (
                      <Button
                        key={level ?? "default"}
                        type="button"
                        role="menuitemradio"
                        aria-checked={variant === level}
                        onClick={() => {
                          chooseVariant(level);
                          // While a turn runs, keep the menu open so the
                          // restart action stays one click away.
                          if (!streaming) setActiveMenu(null);
                        }}
                      >
                        <AnimatedActionIcon icon={ZapIcon} size={17} />
                        <span className="composer-permission-option-copy">
                          <strong>{level ? level[0].toUpperCase() + level.slice(1) : tr("chat.modelDefault")}</strong>
                          <small>
                            {level
                              ? `${tr("chat.variantSends")} "${level}" ${locale === "es" ? "con el siguiente mensaje." : "with the next message."}`
                              : tr("chat.variantDefault")}
                          </small>
                        </span>
                        {variant === level && <AnimatedActionIcon icon={CheckIcon} size={15} />}
                      </Button>
                    ))}
                    <p>
                      {tr(streaming ? "chat.reasoningAppliesRestart" : "chat.permAppliesNext")}
                    </p>
                    {streaming && lastPrompt.current && (
                      <Button
                        type="button"
                        className="composer-reasoning-restart"
                        onClick={() => {
                          restartTurnRef.current = {
                            prompt: lastPrompt.current,
                            attachments: lastTurnAttachments.current,
                          };
                          setActiveMenu(null);
                          stop();
                        }}
                      >
                        {variant ? tr("chat.restartTurn") : tr("chat.restartTurnDefault")} {variant ?? ""}
                      </Button>
                    )}
                  </div>
                  <Button type="button" className="menu-scrim" onClick={() => setActiveMenu(null)} aria-label={tr("chat.closeReasoning")} tabIndex={-1} />
                </>}
              </div>
            ) : null}
            </div>
            <div className="composer-actions">
              {thread && (
                <Button
                  type="button"
                  className={`composer-attach-btn${pathOpen ? " is-active" : ""}`}
                  onClick={() => (pathOpen ? closePathPicker() : openPathPicker())}
                  aria-label={tr("chat.attachPath")}
                  aria-expanded={pathOpen}
                  data-tip={tr("chat.attachFileFolder")}
                  data-tip-pos="above"
                >
                  <AnimatedActionIcon icon={FolderIcon} size={16} aria-hidden="true" />
                </Button>
              )}
              {clipAllowed && (
                <>
                  <Input
                    ref={fileInputRef}
                    type="file"
                    accept={
                      capabilities?.known && capabilities.image === false
                        ? "application/pdf"
                        : capabilities?.known && capabilities.pdf === false
                          ? "image/*"
                          : "image/*,application/pdf"
                    }
                    multiple
                    hidden
                    onChange={(e) => {
                      void addFiles(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <Button
                    type="button"
                    className="composer-attach-btn"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={streaming || turnActiveRef.current}
                    aria-label={tr("chat.attachImagePdf")}
                    data-tip={tr(streaming ? "chat.attachWait" : "chat.attachImagePdf")}
                    data-tip-pos="above"
                  >
                    <AnimatedActionIcon icon={PaperclipIcon} size={16} aria-hidden="true" />
                  </Button>
                </>
              )}
              {streaming ? (
                <div className="composer-action">
                  {escapeStopArmed && (
                    <span className="stop-confirm" role="status">{tr("chat.pressEscAgain")} <kbd>Esc</kbd> {tr("chat.againToStop")}</span>
                  )}
                  <Button
                    type="button"
                    className="send-btn"
                    onClick={stop}
                    aria-label={tr("chat.stop")}
                    data-tip={escapeStopArmed ? undefined : tr("chat.stop")}
                    data-tip-pos="above"
                  >
                    <span className="stop-glyph" aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <Button
                  type="submit"
                  className="send-btn"
                  disabled={!draft.trim() && attachments.length === 0}
                  aria-label={tr("chat.send")}
                  data-tip={tr("chat.send")}
                  data-tip-pos="above"
                >
                  <AnimatedActionIcon icon={ArrowUpIcon} size={16} aria-hidden="true" />
                </Button>
              )}
            </div>
          </div>
          {attachError && <p className="composer-attach-error" role="status">{attachError}</p>}
          </form>
        </div>
      )}
      {!stuck && (
        <Button
          type="button"
          className="scroll-to-bottom"
          data-slot="scroll-to-bottom"
          aria-label={tr("chat.scrollToBottom")}
          onClick={scrollToBottomClick}
        >
          ↓
        </Button>
      )}
    </main>
  );
}

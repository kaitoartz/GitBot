"use client";

import AnimatedActionIcon from "./animated-action-icon";
import { ChevronsLeftIcon } from "@animateicons/react/lucide/chevrons-left-icon";
import { ChevronsRightIcon } from "@animateicons/react/lucide/chevrons-right-icon";
import { CheckIcon } from "@animateicons/react/lucide/check-icon";
import { ShoppingBagIcon } from "@animateicons/react/lucide/shopping-bag-icon";
import { DownloadIcon } from "@animateicons/react/lucide/download-icon";
import { UserIcon } from "@animateicons/react/lucide/user-icon";
import { PlusIcon } from "@animateicons/react/lucide/plus-icon";
import { PencilIcon } from "@animateicons/react/lucide/pencil-icon";
import { CodeIcon } from "@animateicons/react/lucide/code-icon";
import { SearchIcon } from "@animateicons/react/lucide/search-icon";
import { TrashIcon } from "@animateicons/react/lucide/trash-icon";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import Link from "./page-link";
import { useUserProfile } from "./app-providers";

import NewBotButton from "./new-bot-button";
import BotProfile from "./bot-profile";
import ProfilePanelOverlay from "./profile-panel-overlay";
import type { LearnMoreKind } from "./learn-more-panel";
import ThreadPanel from "./thread-panel";
import ThemeButton from "./theme-button";
import { moveMenuFocus } from "./share-dropdown";

import { useToast } from "./toast";
import BotFace from "./bot-face";
import { chatMascotActivity } from "../lib/chat-mascot-activity";
import BotName from "./bot-name";
import { botTile } from "./bot-avatar";
import TopBar from "./top-bar";
import CloudEntry, { useCloudWorkspace } from "./cloud-entry";
import { applyAppearancePrefs, loadAppearancePrefs } from "../lib/appearance-prefs";
import { t, useLocale, type MessageKey } from "../lib/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";

import {
  botSetupAction,
  createBot,
  createThread,
  deleteThread,
  getBots,
  getRuns,
  getSessionStatus,
  getThreads,
  type BotRun,
} from "../lib/api";
import { getAvatarPref, setAvatarPref, resolveAvatar, defaultMascotFor, type AvatarPref } from "../lib/avatar-prefs";
import { loadBotOrder, saveBotOrder } from "../lib/bot-order";
import type { Bot, ThreadFull } from "../lib/gitbot";
import { setupPrompt, type SetupRunKind } from "../lib/setup";
import useGlobalShortcuts from "../hooks/use-global-shortcuts";
import { useScrollEdge } from "../lib/use-scroll-edge";
import "../v2-theme.css";
import "../onboarding/onboarding.css";

const Chat = dynamic(() => import("./chat"), { ssr: false });
const BotForm = dynamic(() => import("./bot-form"), { ssr: false });
const UserProfile = dynamic(() => import("./user-profile"), { ssr: false });
const LearnMorePanel = dynamic(() => import("./learn-more-panel"), { ssr: false });
const OnboardingFlow = dynamic(() => import("./onboarding-flow"), { ssr: false });
const SettingsModal = dynamic(() => import("./settings-modal"), { ssr: false });
const CreateBotWithAgentModal = dynamic(
  () => import("./share-modals").then((mod) => mod.CreateBotWithAgentModal),
  { ssr: false },
);
const ImportModal = dynamic(
  () => import("./share-modals").then((mod) => mod.ImportModal),
  { ssr: false },
);
const ShareModal = dynamic(
  () => import("./share-modals").then((mod) => mod.ShareModal),
  { ssr: false },
);
const ConfirmDeleteThreadModal = dynamic(
  () => import("./confirm-delete-modal").then((mod) => mod.ConfirmDeleteThreadModal),
  { ssr: false },
);

const DEFAULT_WIDTH = 260;
const COLLAPSED_WIDTH = 96;
// Three 32px header buttons + "Your bots" + side padding: anything less
// truncates the title.
const MIN_WIDTH = 240;
const MAX_WIDTH = 420;
const THREADS_WIDTH = 248;
const THREADS_MIN = 200;
const THREADS_MAX = 480;
const SIDE_WIDTH_KEY = "gitbot-v2-side-width";
const THREADS_WIDTH_KEY = "gitbot-v2-threads-width";
// Smart session grouping (GIT-UI-10): group order and the localStorage
// key holding which groups are collapsed.
const SESSION_GROUP_KEYS = [
  "session.today",
  "session.yesterday",
  "session.last7",
  "session.older",
] as const satisfies readonly MessageKey[];
const SESSION_GROUP_COLLAPSED_KEY = "gitbot:thread-group-collapsed";

function loadCollapsedGroups(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(SESSION_GROUP_COLLAPSED_KEY);
    if (raw) return JSON.parse(raw) as Record<string, boolean>;
  } catch {
    // corrupted storage — start expanded
  }
  return {};
}

/** Date bucket for a thread's updatedAt: today, yesterday, last 7 days, older. */
function sessionGroupKey(updatedAt: string): MessageKey {
  const date = new Date(updatedAt);
  if (Number.isNaN(date.getTime())) return "session.older";
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfYesterday = startOfToday - 24 * 60 * 60 * 1000;
  const startOfSevenDays = startOfToday - 7 * 24 * 60 * 60 * 1000;
  const t = date.getTime();
  if (t >= startOfToday) return "session.today";
  if (t >= startOfYesterday) return "session.yesterday";
  if (t >= startOfSevenDays) return "session.last7";
  return "session.older";
}

function storeWidth(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // private mode — widths just won't persist
  }
}

function avatarFor(id: string): AvatarPref {
  return resolveAvatar(getAvatarPref(id), {
    mascot: defaultMascotFor(id),
    color: botTile(id),
  });
}

function needsSetup(bot: Bot) {
  return !!bot.setupInstructions && bot.setupStatus !== "complete";
}

type SessionGroup = { label: string; threads: ThreadFull[] };

type Modal = { kind: "share"; bot: Bot; view?: "options" | "code" | "publish" } | { kind: "import" } | { kind: "create-agent" } | { kind: "delete-thread"; thread: ThreadFull } | null;

export default function V2() {
  return <CloudEntry><V2Workspace /></CloudEntry>;
}

type CloudWorkspace = {
  user: { login: string; id: number; avatarUrl?: string };
  repoPath: string;
  repoName: string;
  openRepoPicker: () => void;
  logout: () => Promise<void>;
};

function V2Workspace() {
  const cloudContext = useCloudWorkspace();
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const cloud: CloudWorkspace = cloudContext?.user
    ? { ...cloudContext, user: cloudContext.user }
    : { user: { login: "", id: 0 }, repoPath: "", repoName: "", openRepoPicker: () => {}, logout: async () => {} };
  const [bots, setBots] = useState<Bot[]>([]);
  const [botsLoading, setBotsLoading] = useState(true);
  const [botsError, setBotsError] = useState<string | null>(null);
  // Manual sidebar order (drag & drop). Local-only: the server keeps bots
  // alphabetical, this is the user's per-browser arrangement of them.
  const [botOrder, setBotOrder] = useState<string[]>(() => loadBotOrder());
  const [dragBotId, setDragBotId] = useState<string | null>(null);
  const [dragOverBotId, setDragOverBotId] = useState<string | null>(null);
  const [threads, setThreads] = useState<ThreadFull[]>([]);
  const [threadsError, setThreadsError] = useState<string | null>(null);
  const [threadsLoading, setThreadsLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [threadByBot, setThreadByBot] = useState<Record<string, string>>({});
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [activityByBot, setActivityByBot] = useState<Record<string, string | null>>({});
  // Bots with a turn in flight, keyed by bot id. The chat only reports the bot
  // whose thread is open, so every other row read "Idle" while it was actually
  // working; this is the server's own answer for all of them.
  const [runs, setRuns] = useState<Record<string, BotRun>>({});
  const [modal, setModal] = useState<Modal>(null);
  const [learnMore, setLearnMore] = useState<LearnMoreKind | null>(null);
  const learnMoreTriggerRef = useRef<HTMLElement | null>(null);
  // Inline bot studio: slides over threads + chat.
  const [editing, setEditing] = useState<Bot | "new" | null>(null);
  // Pending sidebar switch target while the studio guards unsaved changes.
  const [switchTo, setSwitchTo] = useState<Bot | null>(null);
  // Bot profile: fills the tray where threads + chat live. Edit dives
  // into the studio on top of it; saving lands back here.
  const [profileId, setProfileId] = useState<string | null>(null);
  // New-thread folder picker: slides over the chat column only.
  const [threadPanel, setThreadPanel] = useState(false);
  // The setup prompt waiting to be sent, tagged with its bot so a switch
  // mid-flight can never deliver it into another bot's thread.
  const [autoSend, setAutoSend] = useState<{ botId: string; prompt: string } | null>(null);
  const [setupRetrying, setSetupRetrying] = useState(false);
  const [pausedSetupIds, setPausedSetupIds] = useState<Record<string, boolean>>({});
  const setupLaunchRef = useRef<string | null>(null);
  // User profile: generic default until set; stored on this device only.
  const { user, saveUser: savedUser } = useUserProfile();
  const [userOpen, setUserOpen] = useState(false);
  const { toast, view: toastView } = useToast();

  const [width, setWidth] = useState<number | null>(null);
  const [threadsWidth, setThreadsWidth] = useState<number | null>(null);
  const sideRef = useRef<HTMLElement | null>(null);
  const threadsAsideRef = useRef<HTMLElement | null>(null);
  const botsHeaderRef = useRef<HTMLDivElement | null>(null);
  const threadsHeaderRef = useRef<HTMLDivElement | null>(null);
  const botsScrollRef = useRef<HTMLDivElement | null>(null);
  const threadsScrollRef = useRef<HTMLDivElement | null>(null);
  const [botsHeaderHeight, setBotsHeaderHeight] = useState(44);
  const [threadsHeaderHeight, setThreadsHeaderHeight] = useState(60);
  const [botsScrolled, setBotsScrolled] = useState(false);
  const [threadsScrolled, setThreadsScrolled] = useState(false);
  const [threadsDragging, setThreadsDragging] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [settled, setSettled] = useState(false);
  const [iconSet, setIconSet] = useState<"full" | "solo">("full");
  const [iconsDim, setIconsDim] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    applyAppearancePrefs(loadAppearancePrefs());
    function onKey(ev: KeyboardEvent) {
      if ((ev.ctrlKey || ev.metaKey) && ev.key === ",") {
        ev.preventDefault();
        setSettingsOpen((o) => !o);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  // Header search: the row morphs — title/collapse/import collapse away,
  // the box opens between search and +, and + rotates 45° into its close.
  const [searchOpen, setSearchOpen] = useState(false);
  // Session group collapse/expand (GIT-UI-10), persisted per group.
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>(loadCollapsedGroups);
  useEffect(() => {
    try {
      localStorage.setItem(SESSION_GROUP_COLLAPSED_KEY, JSON.stringify(collapsedGroups));
    } catch {
      // private mode — collapse state won't persist
    }
  }, [collapsedGroups]);
  function toggleSessionGroup(label: string) {
    setCollapsedGroups((prev) => ({ ...prev, [label]: !prev[label] }));
  }
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement | null>(null);
  const searchBtnRef = useRef<HTMLButtonElement | null>(null);
  const createBtnRef = useRef<HTMLButtonElement | null>(null);
  const collapsedCreateRef = useRef<HTMLDivElement | null>(null);
  const createMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!createMenuOpen) return;
    const frame = requestAnimationFrame(() => createMenuRef.current?.querySelector<HTMLButtonElement>("button")?.focus());
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      setCreateMenuOpen(false);
      (createBtnRef.current ?? collapsedCreateRef.current?.querySelector<HTMLButtonElement>("button"))?.focus();
    }
    document.addEventListener("keydown", escape);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("keydown", escape); };
  }, [createMenuOpen]);

  function closeSearch() {
    setSearchOpen(false);
    setQuery("");
    searchBtnRef.current?.focus({ preventScroll: true });
  }

  function createBotMenu() {
    return createMenuOpen && <>
      <div ref={createMenuRef} className="chat-options-menu bot-create-menu" role="menu" aria-label={tr("shell.addBot")} onKeyDown={moveMenuFocus}>
        <Button type="button" role="menuitem" onClick={() => { setCreateMenuOpen(false); openBotEditor("new"); }}>
          <AnimatedActionIcon icon={PencilIcon} size={15} aria-hidden="true" />
          <span className="chat-menu-label">{tr("shell.createManually")}</span>
        </Button>
        <Button type="button" role="menuitem" onClick={() => { setCreateMenuOpen(false); dismissLearnMore(); setModal({ kind: "create-agent" }); }}>
          <AnimatedActionIcon icon={CodeIcon} size={15} aria-hidden="true" />
          <span className="chat-menu-label">{tr("shell.createWithAgent")}</span>
        </Button>
        <Button type="button" role="menuitem" onClick={() => { setCreateMenuOpen(false); dismissLearnMore(); setModal({ kind: "import" }); }}>
          <AnimatedActionIcon icon={DownloadIcon} size={15} aria-hidden="true" />
          <span className="chat-menu-label">{tr("shell.importBot")}</span>
        </Button>
      </div>
      <Button type="button" className="menu-scrim" onClick={() => setCreateMenuOpen(false)} aria-label={tr("shell.closeMenu")} tabIndex={-1} />
    </>;
  }

  // Threads header search: same morph as the bots header — title collapses
  // away, the box opens between search and +, + rotates into its close.
  const [threadSearchOpen, setThreadSearchOpen] = useState(false);
  const [threadQuery, setThreadQuery] = useState("");
  const threadSearchRef = useRef<HTMLInputElement | null>(null);
  const threadSearchBtnRef = useRef<HTMLButtonElement | null>(null);

  function closeThreadSearch() {
    setThreadSearchOpen(false);
    setThreadQuery("");
    threadSearchBtnRef.current?.focus({ preventScroll: true });
  }

  useGlobalShortcuts(
    {
      newThread:       () => newThread(),
      searchBots:      () => searchOpen ? closeSearch() : setSearchOpen(true),
      searchThreads:   () => threadSearchOpen ? closeThreadSearch() : setThreadSearchOpen(true),
    },
    !modal && !learnMore && !userOpen,
  );
  const startX = useRef(0);
  const startWidth = useRef(DEFAULT_WIDTH);
  const tStartX = useRef(0);
  const tStartWidth = useRef(THREADS_WIDTH);
  const settleTimer = useRef<number | null>(null);
  const undimTimer = useRef<number | null>(null);

  const loadBots = useCallback(() => {
    setBotsError(null);
    setBotsLoading(true);
    getBots()
      .then(({ bots }) => {
        setBots(bots);
        setSelectedId((prev) => prev ?? bots[0]?.id ?? null);
      })
        .catch((e) => setBotsError(e instanceof Error ? e.message : tr("shell.loadingBots")))
      .finally(() => setBotsLoading(false));
  }, []);

  useEffect(loadBots, [loadBots]);

  // Widths: null means "CSS owns it" — layout.tsx sets --v2-side-w /
  // --v2-threads-w before paint, so the first paint is already final.
  // React writes an inline width only after a drag or reset (persisted).
  useEffect(() => {
    if (width != null) storeWidth(SIDE_WIDTH_KEY, width);
  }, [width]);

  useEffect(() => {
    if (threadsWidth != null) storeWidth(THREADS_WIDTH_KEY, threadsWidth);
  }, [threadsWidth]);

  // Focus the field without scrolling anything: it mounts in normal flow,
  // but preventScroll keeps this true even if that ever changes.
  useEffect(() => {
    if (searchOpen) searchRef.current?.focus({ preventScroll: true });
  }, [searchOpen]);

  useEffect(() => {
    if (threadSearchOpen) threadSearchRef.current?.focus({ preventScroll: true });
  }, [threadSearchOpen]);

  // Which bots are working right now. One in-memory read on the server, and the
  // only way a row can show real time while its own chat is not the open one.
  useEffect(() => {
    let alive = true;
    const load = () => {
      getRuns()
        .then(({ runs }) => {
          if (!alive) return;
          const next: Record<string, BotRun> = {};
          for (const run of runs) next[run.botId] = run;
          setRuns(next);
        })
        .catch(() => {
          // The rail is decoration: a failed poll must not raise an error.
        });
    };
    load();
    const timer = setInterval(load, 3000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    const entries = [
      [botsHeaderRef.current, setBotsHeaderHeight],
      [threadsHeaderRef.current, setThreadsHeaderHeight],
    ] as const;
    const observers: ResizeObserver[] = [];
    for (const [node, setHeight] of entries) {
      if (!node) continue;
      const measure = () => {
        const style = getComputedStyle(node);
        const margins = parseFloat(style.marginTop) + parseFloat(style.marginBottom);
        setHeight(Math.ceil(node.getBoundingClientRect().height + margins));
      };
      measure();
      const observer = new ResizeObserver(measure);
      observer.observe(node);
      observers.push(observer);
    }
    return () => observers.forEach((observer) => observer.disconnect());
  }, [botsLoading]);

  const bot = bots.find((b) => b.id === selectedId) ?? null;
  const profileBot = bots.find((b) => b.id === profileId) ?? null;
  // The profile stays mounted under the studio: opening edit slides the
  // studio over it, closing slides back to it.
  const showProfile = profileBot != null;

  // Live rail status: the chat's activity sentence shortened to one word.
  // Anything unrecognized is honestly just "Working".
  function shortActivity(a: string | null): string | null {
    if (!a) return null;
    if (a.startsWith("Thinking")) return tr("shell.thinking");
    if (a.startsWith("Retrying")) return tr("shell.retrying");
    if (a.startsWith("Waiting")) return tr("shell.waiting");
    const m = a.match(/^Running (.+?)…$/);
    if (m) {
      const toolKey = ({
        Read: "shell.reading",
        Edit: "shell.editing",
        Write: "shell.writing",
        Bash: "shell.running",
        Grep: "shell.searching",
        Glob: "shell.finding",
      } as Record<string, MessageKey>)[m[1]];
      return toolKey ? tr(toolKey) : tr("shell.working");
    }
    return tr("shell.working");
  }
  const activeLabel = bot ? shortActivity(activityByBot[bot.id] ?? null) : null;
  const reportActivity = useCallback((activity: string | null) => {
    if (!bot?.id) return;
    const botId = bot.id;
    setActivityByBot((current) =>
      current[botId] === activity ? current : { ...current, [botId]: activity },
    );
  }, [bot?.id]);
  /**
   * The rail label for one bot. The open chat speaks first (it is the live
   * stream, and knows which tool is running); every other bot gets the
   * server's snapshot, so a bot left in the background still shows that it is
   * working instead of claiming to be idle.
   */
  function railLabel(botId: string): string | null {
    const run = runs[botId];
    const base =
      botId === bot?.id && activeLabel
        ? activeLabel
        : shortActivity(run?.activity ?? null);
    // A turn's age on the label: the difference between "alive and slow" and
    // "dead" — the single most asked question about a long-running bot.
    if (base && run?.startedAt && typeof run.startedAt === "number") {
      const secs = Math.max(0, Math.round((Date.now() - run.startedAt) / 1000));
      if (secs >= 60) {
        const m = Math.floor(secs / 60);
        return `${base} · ${m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m}m`}`;
      }
    }
    return base;
  }
  const setupRequired = !!bot && needsSetup(bot);
  const setupThread = useMemo(() => threads.find((t) => t.kind === "setup") ?? null, [threads]);
  const workThreads = useMemo(() => threads.filter((t) => t.kind !== "setup"), [threads]);

  const searchText = query.trim().toLowerCase();
  const orderedBots = useMemo(() => {
    const botRank = new Map(botOrder.map((id, i) => [id, i]));
    return [...bots].sort(
      (a, b) => (botRank.get(a.id) ?? Infinity) - (botRank.get(b.id) ?? Infinity),
    );
  }, [bots, botOrder]);
  const visibleBots = useMemo(
    () => searchText
      ? orderedBots.filter((b) => b.name.toLowerCase().includes(searchText))
      : orderedBots,
    [orderedBots, searchText],
  );

  /** Commit a drop: move `dragId` to where `overId` sits, first to last. */
  function reorderBot(dragId: string, overId: string) {
    if (dragId === overId) return;
    const ids = orderedBots.map((b) => b.id);
    const from = ids.indexOf(dragId);
    const to = ids.indexOf(overId);
    if (from === -1 || to === -1) return;
    ids.splice(to, 0, ...ids.splice(from, 1));
    setBotOrder(ids);
    saveBotOrder(ids);
  }

  const threadSearchText = threadQuery.trim().toLowerCase();
  const visibleThreads = useMemo(
    () => threadSearchText
      ? workThreads.filter((t) => t.title.toLowerCase().includes(threadSearchText))
      : workThreads,
    [workThreads, threadSearchText],
  );
  const threadGroups: SessionGroup[] = useMemo(() => {
    const map = new Map<MessageKey, ThreadFull[]>();
    for (const t of visibleThreads) {
      const key = sessionGroupKey(t.updatedAt);
      const list = map.get(key);
      if (list) list.push(t);
      else map.set(key, [t]);
    }
    return SESSION_GROUP_KEYS.filter((key) => map.has(key)).map(
      (key) => ({ label: tr(key), threads: map.get(key)! }),
    );
  }, [visibleThreads, locale]);
  const botsScrollEdge = useScrollEdge(
    botsScrollRef,
    `${collapsed}:${botsLoading}:${visibleBots.length}`,
  );
  const threadsScrollEdge = useScrollEdge(
    threadsScrollRef,
    `${bot?.id ?? "no-bot"}:${threadsLoading}:${visibleThreads.length}`,
  );

  useEffect(() => {
    const entries = [
      [botsScrollRef.current, setBotsScrolled],
      [threadsScrollRef.current, setThreadsScrolled],
    ] as const;
    const cleanups: (() => void)[] = [];
    for (const [node, setScrolled] of entries) {
      if (!node) continue;
      const update = () => setScrolled(node.scrollTop > 1);
      update();
      node.addEventListener("scroll", update, { passive: true });
      cleanups.push(() => node.removeEventListener("scroll", update));
    }
    return () => cleanups.forEach((cleanup) => cleanup());
  }, [botsLoading, visibleBots.length, bot?.id, threadsLoading, visibleThreads.length]);

  const threadsReqRef = useRef(0);
  const refreshThreads = useCallback((botId: string) => {
    const reqId = ++threadsReqRef.current;
    setThreadsLoading(true);
    setThreadsError(null);
    getThreads(botId)
      .then(({ threads }) => {
        if (threadsReqRef.current !== reqId) return;
        setThreads(threads);
        setThreadByBot((prev) => {
          if (
            prev[botId] &&
            threads.some((t) => t.id === prev[botId] && t.kind !== "setup")
          ) {
            return prev;
          }
          const firstWorkThread = threads.find((t) => t.kind !== "setup");
          if (firstWorkThread) return { ...prev, [botId]: firstWorkThread.id };
          const { [botId]: _removed, ...rest } = prev;
          return rest;
        });
      })
      .catch((e) => {
        if (threadsReqRef.current !== reqId) return;
        setThreadsError(e instanceof Error ? e.message : tr("shell.loadingThreads"));
      })
      .finally(() => {
        if (threadsReqRef.current !== reqId) return;
        setThreadsLoading(false);
      });
  }, []);

  useEffect(() => {
    if (bot) refreshThreads(bot.id);
    else {
      setThreads([]);
      // No bot yet because bots are still loading is not the same as no
      // bot at all — only settle when bots are in.
      if (!botsLoading) setThreadsLoading(false);
    }
  }, [bot?.id, botsLoading, refreshThreads]);

  // A pending setup prompt belongs to the bot it was made for.
  useEffect(() => {
    setAutoSend((prev) => (prev && prev.botId !== bot?.id ? null : prev));
  }, [bot?.id]);

  const activeThread = setupRequired
    ? setupThread
    : workThreads.find((t) => t.id === (bot ? threadByBot[bot.id] : undefined)) ??
      workThreads[0] ??
      null;
  // When the selected bot also appears in the empty chat panel, both
  // renderings act as one character: same pose and same pointer gaze.
  const mirroredEmptyBotId =
    bot && !setupRequired && !threadsLoading && workThreads.length === 0
      ? bot.id
      : null;

  // Activating a bot that owes this machine setup immediately enters its
  // setup run. The setup thread is implementation detail, so it never needs
  // a click in the thread rail to begin or resume.
  useEffect(() => {
    if (!bot || !setupRequired || threadsLoading) return;
    if (setupThread) {
      if (!setupThread.messageCount && setupLaunchRef.current !== setupThread.id) {
        setupLaunchRef.current = setupThread.id;
        setAutoSend({
          botId: bot.id,
          prompt: setupPrompt({
            setupInstructions: bot.setupInstructions ?? "",
            botInstructions: bot.instructions,
          }),
        });
      }
      return;
    }
    const launchKey = `create:${bot.id}`;
    if (setupLaunchRef.current === launchKey) return;
    setupLaunchRef.current = launchKey;
    openSetup(bot.id);
    // openSetup intentionally owns the network flow; its inputs are all
    // represented above, and including it would re-run on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bot?.id, setupRequired, setupThread?.id, setupThread?.messageCount, threadsLoading]);

  function toggleCollapse() {
    setCreateMenuOpen(false);
    if (settleTimer.current) {
      clearTimeout(settleTimer.current);
      settleTimer.current = null;
    }
    if (undimTimer.current) {
      clearTimeout(undimTimer.current);
      undimTimer.current = null;
    }
    // The collapsed rail fits one button — search can't survive the trip,
    // so it closes first and the normal icon flow takes over.
    setSearchOpen(false);
    setQuery("");
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (!collapsed) {
      setCollapsed(true);
      setIconsDim(true);
      // Must match the sidebar travel duration (--duration-slow, 450ms).
      // Landing is two beats: swap sets while still invisible, then fade
      // in — so neither the centering flip nor the set swap ever pops.
      if (reduced) {
        setSettled(true);
        setIconSet("solo");
        setIconsDim(false);
      } else {
        settleTimer.current = window.setTimeout(() => {
          setSettled(true);
          setIconSet("solo");
          undimTimer.current = window.setTimeout(() => {
            setIconsDim(false);
          }, 80);
        }, 450);
      }
    } else {
      setSettled(false);
      setCollapsed(false);
      setIconsDim(true);
      if (reduced) {
        setIconSet("full");
        setIconsDim(false);
      } else {
        settleTimer.current = window.setTimeout(() => {
          setIconSet("full");
          undimTimer.current = window.setTimeout(() => {
            setIconsDim(false);
          }, 80);
        }, 450);
      }
    }
  }

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      if (undimTimer.current) clearTimeout(undimTimer.current);
    },
    [],
  );

  const onHandleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      if (collapsed) return;
      setDragging(true);
      startX.current = e.clientX;
      startWidth.current =
        sideRef.current?.getBoundingClientRect().width ?? width ?? DEFAULT_WIDTH;
      document.body.style.cursor = "ew-resize";
      document.body.style.userSelect = "none";

      function onMove(ev: MouseEvent) {
        const next = startWidth.current + ev.clientX - startX.current;
        setWidth(Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, next)));
      }
      function onUp() {
        setDragging(false);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      }
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [width, collapsed],
  );

  const onThreadsHandleMouseDown = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault();
      setThreadsDragging(true);
      tStartX.current = e.clientX;
      tStartWidth.current =
        threadsAsideRef.current?.getBoundingClientRect().width ??
        threadsWidth ??
        THREADS_WIDTH;
      document.body.style.cursor = "ew-resize";
      document.body.style.userSelect = "none";

      function onMove(ev: MouseEvent) {
        const next = tStartWidth.current + ev.clientX - tStartX.current;
        setThreadsWidth(Math.min(THREADS_MAX, Math.max(THREADS_MIN, next)));
      }
      function onUp() {
        setThreadsDragging(false);
        document.body.style.cursor = "";
        document.body.style.userSelect = "";
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
      }
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    },
    [threadsWidth],
  );

  function dismissLearnMore() {
    setLearnMore(null);
  }

  function toggleUserProfile() {
    dismissLearnMore();
    if (!userOpen) {
      setThreadPanel(false);
      setProfileId(null);
    }
    setUserOpen((open) => !open);
  }

  function openLearnMore(kind: "share" | "import" | "permissions") {
    learnMoreTriggerRef.current = document.activeElement as HTMLElement | null;
    setLearnMore(kind);
  }

  function backFromLearnMore() {
    setLearnMore(null);
    requestAnimationFrame(() => learnMoreTriggerRef.current?.focus({ preventScroll: true }));
  }

  function openBotProfile(id: string) {
    dismissLearnMore();
    setThreadPanel(false);
    setUserOpen(false);
    setProfileId(id);
  }

  function openBotEditor(target: Bot | "new") {
    dismissLearnMore();
    setThreadPanel(false);
    setUserOpen(false);
    setEditing(target);
  }

  /** Opens the setup thread (making one first if missing) and auto-sends
   *  the opening prompt into it when it is still empty. */
  function openSetup(botId: string, kind: SetupRunKind = "start", sourceBot?: Bot) {
    const setupBot = sourceBot ?? bots.find((candidate) => candidate.id === botId);
    if (!setupBot?.setupInstructions) return Promise.resolve();
    const prompt = setupPrompt({
      setupInstructions: setupBot.setupInstructions,
      botInstructions: setupBot.instructions,
      kind,
    });
    return getThreads(botId)
      .then(({ threads: list }) => {
        setThreads(list);
        const found = list.find((t) => t.kind === "setup");
        if (found) {
          if (kind !== "start" || !found.messageCount) setAutoSend({ botId, prompt });
          return;
        }
        return botSetupAction(botId, "reset").then(() => getThreads(botId)).then(({ threads: fresh }) => {
          setThreads(fresh);
          const t = fresh.find((x) => x.kind === "setup");
          if (t) {
            setAutoSend({ botId, prompt });
          }
        });
      })
      .catch((e) => toast(e instanceof Error ? e.message : String(e)));
  }

  function retrySetup() {
    if (!bot) return;
    setSetupRetrying(true);
    botSetupAction(bot.id, "reset")
      .then(({ bot: updated }) => {
        setBots((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
        return openSetup(updated.id, "continue").then(() => {
          setPausedSetupIds((prev) => ({ ...prev, [updated.id]: false }));
        });
      })
      .catch((e) => toast(e instanceof Error ? e.message : String(e)))
      .finally(() => setSetupRetrying(false));
  }

  /** Called right after a bot lands here, whether created or imported. */
  function afterBotAdded(added: Bot, pref: AvatarPref) {
    setAvatarPref(added.id, pref);
    loadBots();
    setSelectedId(added.id);
    getThreads(added.id)
      .then(({ threads: list }) => {
        setThreads(list);
        setThreadByBot((prev) => ({ ...prev, [added.id]: list[0]?.id }));
      })
      .catch(() => {});
  }

  function savedBot(saved: Bot, pref: AvatarPref) {
    const setupChanged =
      editing !== "new" &&
      editing != null &&
      editing.setupInstructions !== saved.setupInstructions &&
      needsSetup(saved);
    setAvatarPref(saved.id, pref);
    setSwitchTo(null);
    if (editing === "new") {
      setEditing(null);
      afterBotAdded(saved, pref);
    } else {
      setEditing(null);
      setBots((prev) => prev.map((b) => (b.id === saved.id ? saved : b)));
      if (setupChanged) {
        setupLaunchRef.current = null;
        openSetup(saved.id, "changed", saved);
      }
    }
  }

  function deletedBot(id: string) {
    setEditing(null);
    setSwitchTo(null);
    setProfileId((prev) => (prev === id ? null : prev));
    setBots((prev) => prev.filter((b) => b.id !== id));
    setSelectedId((prev) => (prev === id ? null : prev));
  }

  /** A guarded studio save completed — refresh the list, then apply the
   *  pending sidebar switch. */
  function switchedBot(saved: Bot, pref: AvatarPref) {
    setAvatarPref(saved.id, pref);
    setBots((prev) => {
      const i = prev.findIndex((b) => b.id === saved.id);
      return i === -1 ? [...prev, saved] : prev.map((b) => (b.id === saved.id ? saved : b));
    });
    const target = switchTo;
    setSwitchTo(null);
    if (target) setEditing(target);
  }

  function applySwitch(target: Bot) {
    setSwitchTo(null);
    setEditing(target);
  }

  /** Sidebar bot rows while panels are open. The studio guards unsaved
   *  work (switch with a Save check); every other panel yields — profile
   *  re-targets, picker re-targets, user panel closes — and the tapped bot
   *  gets selected. */
  function botRowClick(b: Bot) {
    dismissLearnMore();
    if (editing) {
      if (editing !== "new" && editing.id === b.id) return; // already editing it
      setSwitchTo(b);
      return;
    }
    setSelectedId(b.id);
    // The user panel is global, not bot-scoped — any bot pick dismisses it.
    setUserOpen(false);
    if (showProfile) {
      openBotProfile(b.id);
    } else if (threadPanel) {
      if (needsSetup(b)) {
        setThreadPanel(false);
      }
      // else: the picker stays open and re-targets via key={bot.id}
    } else if (b.id === bot?.id) {
      openBotProfile(b.id);
    }
  }

  function refreshAfterTurn() {
    if (!bot) return;
    const current = bot;
    refreshThreads(current.id);
    // A turn may change bot metadata server-side. In particular a setup
    // run's verdict is recorded by the server from the agent's own reply
    // (never from sub-agent output), so the bot is re-read rather than
    // judged here from streamed text.
    getBots().then(
      ({ bots: nextBots }) => {
        setBots(nextBots);
        const updated = nextBots.find((candidate) => candidate.id === current.id);
        if (!updated || !needsSetup(current)) return;
        if (updated.setupStatus === "complete") {
          setPausedSetupIds((prev) => ({ ...prev, [updated.id]: false }));
          toast(`${updated.name} ${tr("shell.ready")}`);
        } else if (updated.setupStatus === "failed") {
          setPausedSetupIds((prev) => ({ ...prev, [updated.id]: false }));
        }
      },
      () => {},
    );
  }

  function threadCreated(thread: ThreadFull) {
    if (!bot) return;
    setThreads((prev) => [thread, ...prev]);
    setThreadByBot((prev) => ({ ...prev, [bot.id]: thread.id }));
    setThreadPanel(false);
  }

  async function removeThread(thread: ThreadFull) {
    if (!bot) return;
    if (thread.sdkSessionId) {
      const running = await getSessionStatus(thread.sdkSessionId)
        .then((status) => status.streaming)
        .catch(() => false);
      if (running) {
        toast(tr("shell.stopBeforeDelete"));
        return;
      }
    }
    setModal({ kind: "delete-thread", thread });
  }

  function confirmDeleteThread(thread: ThreadFull) {
    if (!bot) return;
    deleteThread(thread.id).then(
      () => {
        setThreads((current) => current.filter((candidate) => candidate.id !== thread.id));
        setThreadByBot((current) => {
          if (current[bot.id] !== thread.id) return current;
          const { [bot.id]: _deleted, ...rest } = current;
          return rest;
        });
      },
      (error) => toast(error instanceof Error ? error.message : String(error)),
    );
  }

  function threadSetupNeeded(message: string) {
    if (!bot) return;
    setThreadPanel(false);
    toast(message);
    refreshThreads(bot.id);
  }

  function threadFailed(message: string) {
    setThreadPanel(false);
    toast(message);
  }

  function createCloudThread() {
    if (!bot || needsSetup(bot)) return;
    const agent = bot.agent || "claude-code";
    createThread(bot.id, cloud.repoPath, agent).then(
      ({ thread }) => {
        setThreads((prev) => [thread, ...prev]);
        setThreadByBot((prev) => ({ ...prev, [bot.id]: thread.id }));
      },
      (error: unknown) => threadFailed(error instanceof Error ? error.message : String(error)),
    );
  }

  function newThread() {
    dismissLearnMore();
    if (!bot || threadPanel) return;
    if (needsSetup(bot)) return;
    setUserOpen(false);
    setProfileId(null);
    if (cloud.user.login) {
      setThreadPanel(false);
      createCloudThread();
      return;
    }
    setThreadPanel(true);
  }

  // No bots yet (and done loading, no error): first run. The onboarding
  // flow takes the whole page; creating or importing reloads bots and
  // lands in the app with the new bot selected.
  if (!botsLoading && !botsError && bots.length === 0) {
    return (
      <div className="page v2">
        <TopBar
          actions={
            <>
              <Link href="/marketplace" className="text-action topbar-marketplace-btn" aria-label={tr("shell.openMarketplace")}>
                <AnimatedActionIcon icon={ShoppingBagIcon} size={16} aria-hidden="true" />
                <span>{tr("shell.marketplace")}</span>
              </Link>
              <span className="topbar-action-separator" aria-hidden="true" />
              <ThemeButton />
            </>
          }
          userName={user.name}
          userPhoto={user.photo}
          cloudUser={cloud.user.login ? cloud.user : undefined}
          cloudRepoName={cloud.repoName || undefined}
          onChangeRepo={cloud.user.login ? cloud.openRepoPicker : undefined}
          onCloudLogout={cloud.user.login ? cloud.logout : undefined}
          onProfile={toggleUserProfile}
        />
        <div className="page-body">
          <OnboardingFlow onDone={loadBots} active={!userOpen} />
          <ProfilePanelOverlay open={userOpen}>
            {userOpen && (
              <UserProfile
                user={user}
                onBack={() => setUserOpen(false)}
                onSaved={savedUser}
              />
            )}
          </ProfilePanelOverlay>
        </div>
        {toastView}
      </div>
    );
  }

  return (
    <div className="page v2">
      <TopBar
        actions={
          <>
            <Link href="/marketplace" className="text-action topbar-marketplace-btn" aria-label={tr("shell.openMarketplace")}>
              <AnimatedActionIcon icon={ShoppingBagIcon} size={16} aria-hidden="true" />
              <span>{tr("shell.marketplace")}</span>
            </Link>
            <span className="topbar-action-separator" aria-hidden="true" />
            <ThemeButton />
          </>
        }
        userName={user.name}
        userPhoto={user.photo}
        cloudUser={cloud.user.login ? cloud.user : undefined}
        cloudRepoName={cloud.repoName || undefined}
        onChangeRepo={cloud.user.login ? cloud.openRepoPicker : undefined}
        onCloudLogout={cloud.user.login ? cloud.logout : undefined}
        onProfile={toggleUserProfile}
        bots={orderedBots}
        threads={workThreads}
        activeBotId={bot?.id ?? null}
        activeThreadId={activeThread?.id ?? null}
        onSelectBot={(id) => setSelectedId(id)}
        onSelectThread={(id) => {
          if (bot) setThreadByBot((prev) => ({ ...prev, [bot.id]: id }));
        }}
        onOpenSettings={() => setSettingsOpen(true)}
      />
      {settingsOpen && (
        <SettingsModal
          open
          onClose={() => setSettingsOpen(false)}
          cloudMode={Boolean(cloudContext)}
        />
      )}
      <div className="page-body">
        <aside
          ref={sideRef}
          className={`side${collapsed ? " closing" : ""}${settled ? " settled" : ""}`}
          style={{
            width: collapsed ? COLLAPSED_WIDTH : (width ?? undefined),
            transition: dragging ? "none" : undefined,
          }}
              aria-label={tr("shell.bots")}
            >
          <div ref={botsHeaderRef} className={`side-head bots-panel-header${searchOpen ? " searching" : ""}${iconSet === "solo" ? " solo" : ""}${botsScrolled ? " is-scrolled" : ""}${createMenuOpen ? " menu-open" : ""}`}>
            {iconSet === "full" && (
              <h2 className="side-title">{tr("shell.bots")}</h2>
            )}
            <span className={iconsDim ? "head-icons dim" : "head-icons"}>
            {iconSet === "solo" ? (
              <Button
                type="button"
                className="collapse-btn fade-in-slow"
                onClick={toggleCollapse}
                aria-expanded={!collapsed}
                  aria-label={tr("shell.expandSidebar")}
                  data-tip={tr("shell.expandSidebar")}
              >
                <AnimatedActionIcon icon={ChevronsRightIcon} size={18} aria-hidden="true" />
              </Button>
            ) : (
              <>
              <Button
                type="button"
                className="collapse-btn fades"
                onClick={toggleCollapse}
                aria-expanded={!collapsed}
                aria-label={tr("shell.collapseSidebar")}
                data-tip={tr("shell.collapseSidebar")}
              >
                <AnimatedActionIcon icon={ChevronsLeftIcon} size={18} aria-hidden="true" />
              </Button>
              <Button
                type="button"
                className="collapse-btn search-lead"
                ref={searchBtnRef}
                onClick={() => {
                  if (searchOpen) searchRef.current?.focus({ preventScroll: true });
                  else { setCreateMenuOpen(false); setSearchOpen(true); }
                }}
                aria-label={tr("shell.searchBots")}
                data-tip={tr("shell.searchBots")}
                aria-hidden={searchOpen || undefined}
                tabIndex={searchOpen ? -1 : 0}
              >
                <AnimatedActionIcon icon={SearchIcon} size={16} aria-hidden="true" />
              </Button>
              <div className="search-box">
                <Input
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") closeSearch();
                  }}
                  placeholder={tr("shell.searchBots")}
                  aria-label={tr("shell.searchBots")}
                  tabIndex={searchOpen ? 0 : -1}
                />
              </div>
              <span className="bot-create-action">
                <Button
                  ref={createBtnRef}
                  type="button"
                  className={`collapse-btn plus-btn${createMenuOpen ? " is-active" : ""}`}
                  aria-label={searchOpen ? tr("shell.closeMenu") : tr("shell.addBot")}
                  aria-expanded={searchOpen ? undefined : createMenuOpen}
                  aria-haspopup={searchOpen ? undefined : "menu"}
                  data-tip={searchOpen ? tr("shell.closeMenu") : tr("shell.addBot")}
                  onClick={() => (searchOpen ? closeSearch() : setCreateMenuOpen((open) => !open))}
                >
                  <AnimatedActionIcon icon={PlusIcon} size={18} aria-hidden="true" />
                </Button>
                {createBotMenu()}
              </span>
              </>
            )}
            </span>
          </div>
          <div
            className="side-scroll-region panel-scroll-under-header"
            style={{ "--scroll-header-height": `${botsHeaderHeight}px` } as React.CSSProperties}
          >
            <div ref={botsScrollRef} className="side-scroll-content bot-scroll-content">
              {botsError ? (
                <p className="threads-empty">
                  {botsError}{" "}
                  <Button type="button" className="link" onClick={loadBots}>
                    {tr("shell.retry")}
                  </Button>
                </p>
              ) : botsLoading && bots.length === 0 ? (
                <div className="bot-skel" aria-label={tr("shell.loadingBots")}>
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="skel bot-skel-row" aria-hidden="true">
                      <i className="bot-skel-avatar" />
                      <span className="bot-skel-lines">
                        <i style={{ width: "58%" }} />
                        <i style={{ width: "38%" }} />
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="bot-list">
                  {visibleBots.map((b, i) => {
                    const setupPending = needsSetup(b);
                    const mirrored = !setupPending && b.id === mirroredEmptyBotId;
                    const run = runs[b.id];
                    const label = railLabel(b.id);
                    return (
                      <div
                        className={`bot-row-wrap${dragBotId === b.id ? " dragging" : ""}${dragOverBotId === b.id && dragBotId !== b.id ? " drag-over" : ""}`}
                        key={b.id}
                        draggable={!searchText}
                        onDragStart={(e) => {
                          setDragBotId(b.id);
                          setDragOverBotId(b.id);
                          e.dataTransfer.effectAllowed = "move";
                          e.dataTransfer.setData("text/plain", b.name);
                        }}
                        onDragEnter={() => {
                          if (dragBotId) setDragOverBotId(b.id);
                        }}
                        onDragOver={(e) => {
                          if (!dragBotId) return;
                          e.preventDefault();
                          e.dataTransfer.dropEffect = "move";
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          if (dragBotId) reorderBot(dragBotId, b.id);
                          setDragBotId(null);
                          setDragOverBotId(null);
                        }}
                        onDragEnd={() => {
                          setDragBotId(null);
                          setDragOverBotId(null);
                        }}
                      >
                        <Button
                          type="button"
                          className={`${b.id === bot?.id ? "bot-row selected" : "bot-row"}${label ? " live" : ""}${setupPending ? " needs-setup" : ""}${searchText ? "" : " msg-in"}`}
                          onClick={() => botRowClick(b)}
                          onMouseEnter={() => setHoverId(b.id)}
                          onMouseLeave={() => setHoverId((prev) => (prev === b.id ? null : prev))}
                          aria-current={b.id === bot?.id ? "true" : undefined}
                        >
                          <span
                            className={`mascot-wrap${setupPending ? " unpowered" : ""}`}
                            data-bot-follow={mirrored ? b.id : undefined}
                          >
                            <BotFace
                              mascot={avatarFor(b.id).mascot}
                              size={44}
                              activity={
                                setupPending
                                  ? undefined
                                  : chatMascotActivity(b.id === bot?.id ? activityByBot[b.id] ?? run?.activity ?? null : run?.activity ?? null)
                              }
                              color={avatarFor(b.id).color}
                              cheer={!setupPending && !mirrored && (hoverId === b.id)}
                              follow={mirrored}
                              still={setupPending || mirrored}
                              unpowered={setupPending}
                              duration={240}
                              phase={i}
                            />
                            <span className="presence" aria-hidden="true" />
                          </span>
                          <span className="bot-row-text">
                            <b>{b.name}</b>
                            <small>
                              <i aria-hidden="true" />
                              {label
                                ? label
                                : setupPending
                                  ? b.setupStatus === "failed"
                                    ? tr("shell.setupPaused")
                                    : tr("shell.setupPending")
                                  : tr("shell.idle")}
                            </small>
                          </span>
                        </Button>
                        <Button
                          type="button"
                          className="bot-profile-btn"
                          aria-label={`${tr("shell.openProfile")} ${b.name}`}
                          data-tip={tr("shell.openProfile")}
                          onClick={() => {
                            openBotProfile(b.id);
                          }}
                        >
                          <AnimatedActionIcon icon={UserIcon} size={16} aria-hidden="true" />
                        </Button>
                      </div>
                    );
                  })}
                  {bots.length === 0 && <p className="threads-empty">{tr("shell.noBotsYet")}</p>}
                  {bots.length > 0 && visibleBots.length === 0 && (
                    <p className="threads-empty">{tr("shell.noBotsMatch")}</p>
                  )}
                </div>
              )}
            </div>
            <div className={`side-scroll-edge side-scroll-edge-bottom${botsScrollEdge === "bottom" ? " is-visible" : ""}`} aria-hidden="true" />
          </div>
          {collapsed && settled && (
            <div ref={collapsedCreateRef} className="collapsed-create-action">
              <NewBotButton onClick={() => setCreateMenuOpen((open) => !open)} />
              {createBotMenu()}
            </div>
          )}
          <span
            className="side-handle"
            onMouseDown={onHandleMouseDown}
            onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
            aria-hidden="true"
          />
        </aside>
        <div className={`tray${editing ? " open" : ""}${showProfile ? " profile-open" : ""}`}>
          <div className="tray-main">
            <aside
              ref={threadsAsideRef}
              className="threads"
              style={{
                width: threadsWidth ?? undefined,
                transition: threadsDragging ? "none" : undefined,
              }}
              aria-label="Threads"
            >
              <div ref={threadsHeaderRef} className={`threads-scroll-header${threadsScrolled ? " is-scrolled" : ""}`}>
              <div className={collapsed ? "threads-bot-wrap open" : "threads-bot-wrap"}>
              <div className={`${activeLabel ? "threads-bot live" : "threads-bot"}${setupRequired ? " needs-setup" : ""}`}>
                <b>{bot?.name ?? ""}</b>
                <small>
                  <i aria-hidden="true" />
                  {activeLabel ??
                    (setupRequired
                      ? bot && pausedSetupIds[bot.id]
                        ? tr("shell.setupPaused")
                        : bot?.setupStatus === "failed"
                        ? tr("shell.setupPaused")
                        : tr("shell.setupPending")
                      : tr("shell.idle"))}
                </small>
              </div>
              </div>
              <div className={threadSearchOpen ? "side-head threads-head-row searching" : "side-head threads-head-row"}>
                <h2 className="side-title">{tr("shell.threads")}</h2>
                <Button
                  type="button"
                  className="collapse-btn search-lead"
                  ref={threadSearchBtnRef}
                  onClick={() => {
                    if (threadSearchOpen) threadSearchRef.current?.focus({ preventScroll: true });
                    else setThreadSearchOpen(true);
                  }}
                  aria-label={tr("shell.searchThreads")}
                  data-tip={tr("shell.searchThreads")}
                  aria-hidden={threadSearchOpen || undefined}
                  tabIndex={threadSearchOpen ? -1 : 0}
                >
                  <AnimatedActionIcon icon={SearchIcon} size={16} aria-hidden="true" />
                </Button>
                <div className="search-box">
                  <Input
                    ref={threadSearchRef}
                    value={threadQuery}
                    onChange={(e) => setThreadQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") closeThreadSearch();
                    }}
                    placeholder={tr("shell.searchThreads")}
                    aria-label={tr("shell.searchThreads")}
                    tabIndex={threadSearchOpen ? 0 : -1}
                  />
                </div>
                <Button
                  type="button"
                  className="collapse-btn plus-btn"
                  aria-label={threadSearchOpen ? tr("shell.closeMenu") : tr("shell.newThread")}
                  data-tip={
                    threadSearchOpen
                      ? tr("shell.closeMenu")
                      : setupRequired
                        ? tr("shell.availableAfterSetup")
                        : tr("shell.newThread")
                  }
                  disabled={setupRequired && !threadSearchOpen}
                  onClick={() => (threadSearchOpen ? closeThreadSearch() : newThread())}
                >
                  <AnimatedActionIcon icon={PlusIcon} size={18} aria-hidden="true" />
                </Button>
              </div>
              </div>
              <div
                className="side-scroll-region panel-scroll-under-header"
                style={{ "--scroll-header-height": `${threadsHeaderHeight}px` } as React.CSSProperties}
              >
                <div ref={threadsScrollRef} className="threads-list">
                  {threadsLoading && workThreads.length === 0 ? (
                    <div className="skel" aria-label={tr("shell.loadingThreads")}>
                      <i style={{ width: "92%", height: 34 }} />
                      <i style={{ width: "97%", height: 34 }} />
                      <i style={{ width: "88%", height: 34 }} />
                    </div>
                  ) : (
                    <>
                      {threadsError && <p className="threads-empty">{threadsError}</p>}
                      {visibleThreads.map((t) => (
                        <div
                          key={t.id}
                          className={`${t.id === activeThread?.id ? "thread-row active" : "thread-row"}${threadSearchText ? "" : " msg-in"}`}
                          aria-current={t.id === activeThread?.id ? "true" : undefined}
                        >
                          <Button
                            type="button"
                            className="thread-open"
                            disabled={setupRequired}
                            title={setupRequired ? tr("shell.availableAfterSetup") : undefined}
                            onClick={() =>
                              bot && setThreadByBot((prev) => ({ ...prev, [bot.id]: t.id }))
                            }
                          >
                            <span className="thread-row-title">{t.title}</span>
                            {t.id === activeThread?.id && <AnimatedActionIcon icon={CheckIcon} className="thread-selected-mark" size={16} aria-hidden="true" />}
                          </Button>
                          <Button
                            type="button"
                            className="thread-kill"
                            aria-label={`${tr("shell.deleteThread")} ${t.title}`}
                            title={tr("shell.deleteThread")}
                            onClick={() => removeThread(t)}
                          >
                            <AnimatedActionIcon icon={TrashIcon} size={14} aria-hidden="true" />
                          </Button>
                        </div>
                      ))}
                      {!threadsError && workThreads.length === 0 && (
                          setupRequired ? (
                          <p className="threads-empty">{tr("shell.threadsUnlock")}</p>
                        ) : (
                          <p className="threads-empty">
                            {locale === "es" ? "Aún no hay hilos. Los hilos nuevos con" : "No threads yet. New threads with"}{" "}
                            <BotName color={bot ? avatarFor(bot.id).color : undefined}>
                              {bot?.name ?? (locale === "es" ? "este bot" : "this bot")}
                            </BotName>{" "}
                            {locale === "es" ? "aparecerán aquí." : "will appear here."}
                          </p>
                        )
                      )}
                      {!threadsError && workThreads.length > 0 && visibleThreads.length === 0 && (
                        <p className="threads-empty">{tr("shell.noThreadsMatch")}</p>
                      )}
                    </>
                  )}
                </div>
                <div className={`side-scroll-edge side-scroll-edge-bottom${threadsScrollEdge === "bottom" ? " is-visible" : ""}`} aria-hidden="true" />
              </div>
              <span
                className="side-handle"
                onMouseDown={onThreadsHandleMouseDown}
                onDoubleClick={() => setThreadsWidth(THREADS_WIDTH)}
                aria-hidden="true"
              />
            </aside>
            <div className={threadPanel ? "chat-col panel-open" : "chat-col"}>
              {bot && <Chat
                thread={activeThread}
                botId={bot?.id}
                botName={bot?.name ?? "bot"}
                botPermissionMode={bot?.permissionMode}
                botAgent={bot?.agent}
                botModel={bot?.model}
                botAvatar={bot ? avatarFor(bot.id) : undefined}
                autoSend={autoSend && autoSend.botId === bot?.id ? autoSend.prompt : null}
                onAutoSent={() => setAutoSend(null)}
                onActivityChange={reportActivity}
                onTurnDone={refreshAfterTurn}
                onShare={bot ? (view) => setModal({ kind: "share", bot, view }) : undefined}
                onLearnMorePermissions={() => openLearnMore("permissions")}
                onOpenBot={bot ? () => openBotProfile(bot.id) : undefined}
                onNewThread={bot && !setupRequired ? newThread : undefined}
                key={activeThread?.id ?? "empty"}
                booting={botsLoading || threadsLoading}
                setup={
                  setupRequired && bot?.setupInstructions
                    ? {
                        status: bot.setupStatus ?? "pending",
                        instructions: bot.setupInstructions,
                        retrying: setupRetrying,
                        paused: !!pausedSetupIds[bot.id],
                        onRetry: retrySetup,
                        onPause: () => setPausedSetupIds((prev) => ({ ...prev, [bot.id]: true })),
                      }
                    : undefined
                }
              />}
              <div className="thread-overlay" aria-hidden={!threadPanel}>
                {threadPanel && bot && !cloud.user.login && (
                  <ThreadPanel
                    key={bot.id}
                    active={!userOpen && !modal && !editing && !showProfile && !learnMore}
                    bot={bot}
                    botAvatar={avatarFor(bot.id)}
                    onClose={() => setThreadPanel(false)}
                    onCreated={threadCreated}
                    onSetupNeeded={threadSetupNeeded}
                    onError={threadFailed}
                  />
                )}
              </div>
            </div>
          </div>
          <div className="profile-overlay" aria-hidden={!showProfile || !!editing}>
            {showProfile && (
              <BotProfile
                key={profileBot.id}
                bot={profileBot}
                pref={avatarFor(profileBot.id)}
                active={!editing && !modal && !userOpen && !learnMore}
                onBack={() => setProfileId(null)}
                onEdit={() => openBotEditor(profileBot)}
                onShare={(view) => setModal({ kind: "share", bot: profileBot, view })}
              />
            )}
          </div>
          <div className="form-overlay" aria-hidden={!editing}>
            {editing && (
              <div className="form-pane">
                <BotForm
                  active={!modal && !userOpen && !learnMore}
                  key={editing === "new" ? "new" : editing.id}
                  bot={editing === "new" ? null : editing}
                  onClose={() => {
                    setEditing(null);
                    setSwitchTo(null);
                  }}
                  onSaved={savedBot}
                  onDeleted={deletedBot}
                  onShare={(b) => setModal({ kind: "share", bot: b })}
                  switchTo={switchTo}
                  onSwitched={switchedBot}
                  onSwitchDiscard={() => switchTo && applySwitch(switchTo)}
                  onSwitchCancel={() => setSwitchTo(null)}
                />
              </div>
            )}
          </div>
          <ProfilePanelOverlay open={userOpen}>
            {userOpen && (
              <UserProfile
                user={user}
                onBack={() => setUserOpen(false)}
                onSaved={savedUser}
              />
            )}
          </ProfilePanelOverlay>
        </div>
      </div>
      {toastView}
      {modal?.kind === "share" && (
        <ShareModal
          bot={modal.bot}
          initialView={modal.view}
          inactive={!!learnMore}
          onClose={() => setModal(null)}
          onLearnMore={() => openLearnMore("share")}
        />
      )}
      {modal?.kind === "import" && (
        <ImportModal
          inactive={!!learnMore}
          onClose={() => setModal(null)}
          onLearnMore={() => openLearnMore("import")}
          onAdd={(parsed) => {
            setModal(null);
            createBot({
              name: String(parsed.name),
              emoji: typeof parsed.emoji === "string" ? parsed.emoji : undefined,
              description: typeof parsed.description === "string" ? parsed.description : undefined,
              instructions: typeof parsed.instructions === "string" ? parsed.instructions : undefined,
              setupInstructions:
                typeof parsed.setupInstructions === "string" ? parsed.setupInstructions : undefined,
              model: typeof parsed.model === "string" ? parsed.model : undefined,
              permissionMode: typeof parsed.permissionMode === "string" ? parsed.permissionMode : undefined,
              allowedTools: Array.isArray(parsed.allowedTools)
                ? (parsed.allowedTools as string[])
                : undefined,
              disallowedTools: Array.isArray(parsed.disallowedTools)
                ? (parsed.disallowedTools as string[])
                : undefined,
              agent: typeof parsed.agent === "string" ? parsed.agent : undefined,
            }).then(
              ({ bot: added }) => afterBotAdded(added, { mascot: "ghost", color: "var(--brand-sun)" }),
              (e) => toast(e instanceof Error ? e.message : String(e)),
            );
          }}
        />
      )}
      {modal?.kind === "delete-thread" && (
        <ConfirmDeleteThreadModal
          title={modal.thread.title}
          onConfirm={() => confirmDeleteThread(modal.thread)}
          onClose={() => setModal(null)}
        />
      )}
      <ProfilePanelOverlay open={!!learnMore} className="learn-more-overlay">
        {learnMore && <LearnMorePanel kind={learnMore} onBack={backFromLearnMore} />}
      </ProfilePanelOverlay>
    </div>
  );
}

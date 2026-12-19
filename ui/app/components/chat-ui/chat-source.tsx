"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";
import { IconChevronDown, IconFile } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import { t, useLocale } from "../../lib/locale";

/* ─── helpers ───────────────────────────────────────────────────────────── */

function sanitizeHref(href: string | undefined): string | undefined {
  if (!href || /[\u0000-\u001f\u007f]/.test(href)) return undefined;
  const trimmed = href.trim();
  const normalized = trimmed.replace(/\\/g, "/");
  if (/^(https?:|mailto:)/i.test(normalized)) return normalized;
  if (trimmed.startsWith("\\") || normalized.startsWith("//")) return undefined;
  if (
    normalized.startsWith("/") ||
    normalized.startsWith("./") ||
    normalized.startsWith("../") ||
    !normalized.includes(":")
  ) {
    return normalized;
  }
  return undefined;
}

function domainInitial(href: string | undefined, title: string | undefined): string {
  if (href) {
    try {
      const { hostname } = new URL(href.startsWith("http") ? href : `https://${href}`);
      return hostname.replace(/^www\./, "").charAt(0).toUpperCase();
    } catch {
      /* fall through */
    }
  }
  return (title ?? "?").charAt(0).toUpperCase();
}

function faviconUrl(href: string | undefined): string | undefined {
  if (!href) return undefined;
  try {
    const { origin } = new URL(href.startsWith("http") ? href : `https://${href}`);
    return `${origin}/favicon.ico`;
  } catch {
    return undefined;
  }
}

/* ─── ChatSource ─────────────────────────────────────────────────────────── */

type SourceType = "url" | "document";

interface ChatSourceContext {
  open: boolean;
  setOpen: (v: boolean) => void;
  openDelay: number;
  closeDelay: number;
  sourceType: SourceType;
  contentId: string;
}

const ChatSourceCtx = createContext<ChatSourceContext | null>(null);

function useChatSourceCtx() {
  const ctx = useContext(ChatSourceCtx);
  if (!ctx) throw new Error("ChatSource sub-component used outside <ChatSource>");
  return ctx;
}

/* ChatSource (root) */
function ChatSourceRoot({
  href,
  sourceType: sourceTypeProp,
  openDelay = 200,
  closeDelay = 200,
  children,
  className,
  style,
  ...rest
}: ComponentProps<"span"> & {
  href?: string;
  sourceType?: SourceType;
  openDelay?: number;
  closeDelay?: number;
}) {
  const [open, setOpenRaw] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const contentId = useId();

  const sourceType: SourceType = sourceTypeProp ?? (href ? "url" : "document");

  const scheduleOpen = useCallback(
    (target: boolean) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      const delay = target ? openDelay : closeDelay;
      timerRef.current = setTimeout(() => setOpenRaw(target), delay);
    },
    [openDelay, closeDelay],
  );

  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);

  useEffect(() => {
    if (!open) return;
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") setOpenRaw(false);
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <ChatSourceCtx.Provider value={{ open, setOpen: scheduleOpen, openDelay, closeDelay, sourceType, contentId }}>
      <span
        data-slot="chat-source"
        data-source-type={sourceType}
        data-open={open ? "true" : "false"}
        className={className}
        style={style}
        onMouseEnter={() => scheduleOpen(true)}
        onMouseLeave={() => scheduleOpen(false)}
        onFocus={() => scheduleOpen(true)}
        onBlur={() => scheduleOpen(false)}
        {...rest}
      >
        {children}
      </span>
    </ChatSourceCtx.Provider>
  );
}

/* ChatSource.Trigger */
function ChatSourceTrigger({
  href,
  children,
  className,
  ...rest
}: ComponentProps<"a"> & ComponentProps<"span"> & { href?: string }) {
  const { open, contentId } = useChatSourceCtx();
  const safe = sanitizeHref(href);

  if (safe) {
    return (
      <a
        data-slot="chat-source-trigger"
        href={safe}
        target="_blank"
        rel="noreferrer noopener"
        aria-expanded={open}
        aria-controls={contentId}
        className={className}
        {...(rest as ComponentProps<"a">)}
      >
        {children}
      </a>
    );
  }
  return (
    <span
      data-slot="chat-source-trigger"
      role="button"
      tabIndex={0}
      aria-expanded={open}
      aria-controls={contentId}
      className={className}
      {...(rest as ComponentProps<"span">)}
    >
      {children}
    </span>
  );
}

/* ChatSource.Icon — favicon with initials fallback */
function ChatSourceIcon({
  href,
  title,
  alt = "",
  className,
}: {
  href?: string;
  title?: string;
  alt?: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  const fav = faviconUrl(href);
  const initial = domainInitial(href, title);

  if (!fav || failed) {
    return (
      <span data-slot="chat-source-icon" aria-hidden="true" className={className}
        style={{ display: "inline-flex", alignItems: "center", justifyContent: "center",
          width: 16, height: 16, borderRadius: "50%", fontSize: 10, fontWeight: 650,
          background: "var(--gb-surface-raised,#1b1b1b)", border: "1px solid var(--gb-border,#262626)",
          color: "var(--gb-text-muted,#9c9c9c)", lineHeight: 1 }}>
        {initial}
      </span>
    );
  }

  return (
    <img
      data-slot="chat-source-icon"
      src={fav}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      width={16}
      height={16}
      onError={() => setFailed(true)}
      className={className}
      style={{ borderRadius: "50%", objectFit: "cover" }}
    />
  );
}

/* ChatSource.DocumentIcon — generic file icon */
function ChatSourceDocumentIcon({ className }: { className?: string }) {
  return (
    <span data-slot="chat-source-icon" aria-hidden="true" className={className}
      style={{ display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: 16, height: 16 }}>
      <IconFile size={13} stroke={1.6} />
    </span>
  );
}

/* ChatSource.Title */
function ChatSourceTitle({ children, className, ...rest }: ComponentProps<"span">) {
  return (
    <span data-slot="chat-source-title" className={className} {...rest}>
      {children}
    </span>
  );
}

/* ChatSource.Preview */
function ChatSourcePreview({ children, className, ...rest }: ComponentProps<"div">) {
  const { open, contentId } = useChatSourceCtx();
  if (!open) return null;
  return (
    <div
      id={contentId}
      data-slot="chat-source-preview"
      role="tooltip"
      className={className}
      {...rest}
    >
      {children}
    </div>
  );
}

export const ChatSource = Object.assign(ChatSourceRoot, {
  Trigger: ChatSourceTrigger,
  Icon: ChatSourceIcon,
  DocumentIcon: ChatSourceDocumentIcon,
  Title: ChatSourceTitle,
  Preview: ChatSourcePreview,
});

/* ─── ChatSources ────────────────────────────────────────────────────────── */

interface ChatSourcesContext {
  open: boolean;
  toggle: () => void;
  disabled: boolean;
  triggerId: string;
  contentId: string;
}

const ChatSourcesCtx = createContext<ChatSourcesContext | null>(null);

function useChatSourcesCtx() {
  const ctx = useContext(ChatSourcesCtx);
  if (!ctx) throw new Error("ChatSources sub-component used outside <ChatSources>");
  return ctx;
}

/* ChatSources (root) */
function ChatSourcesRoot({
  open: openProp,
  defaultOpen = false,
  onOpenChange,
  disabled = false,
  children,
  className,
  style,
  ...rest
}: ComponentProps<"div"> & {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  disabled?: boolean;
}) {
  const locale = useLocale();
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isControlled = openProp !== undefined;
  const open = isControlled ? openProp : internalOpen;
  const triggerId = useId();
  const contentId = useId();

  const toggle = useCallback(() => {
    const next = !open;
    if (!isControlled) setInternalOpen(next);
    onOpenChange?.(next);
  }, [open, isControlled, onOpenChange]);

  useEffect(() => {
    if (!open) return;
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") toggle();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, toggle]);

  return (
    <ChatSourcesCtx.Provider value={{ open, toggle, disabled, triggerId, contentId }}>
      <div
        data-slot="chat-sources"
        data-open={open ? "true" : "false"}
        data-state={open ? "open" : "closed"}
        className={className}
        style={style}
        {...rest}
      >
        {children}
      </div>
    </ChatSourcesCtx.Provider>
  );
}

/* ChatSources.Trigger */
function ChatSourcesTrigger({
  children,
  className,
  ...rest
}: ComponentProps<"button"> & { children?: ReactNode }) {
  const locale = useLocale();
  const { open, toggle, disabled, triggerId, contentId } = useChatSourcesCtx();
  return (
    <Button
      id={triggerId}
      type="button"
      data-slot="chat-sources-trigger"
      aria-expanded={open}
      aria-controls={contentId}
      aria-label={open ? t(locale, "chatSources.collapse") : t(locale, "chatSources.expand")}
      disabled={disabled}
      onClick={toggle}
      className={className}
      {...rest}
    >
      {children ?? t(locale, "chatSources.label")}
      <IconChevronDown
        data-slot="chat-sources-chevron"
        size={12}
        stroke={2}
        aria-hidden="true"
      />
    </Button>
  );
}

/* ChatSources.Content — animated height collapse */
function ChatSourcesContent({ children, className, ...rest }: ComponentProps<"div">) {
  const { contentId, triggerId } = useChatSourcesCtx();
  return (
    <div
      id={contentId}
      data-slot="chat-sources-content"
      role="region"
      aria-labelledby={triggerId}
      className={className}
      {...rest}
    >
      <div>{children}</div>
    </div>
  );
}

/* ChatSources.List */
function ChatSourcesList({
  children,
  className,
  ...rest
}: ComponentProps<"ul"> & { children?: ReactNode }) {
  return (
    <ul data-slot="chat-sources-list" className={className} {...rest}>
      {children}
    </ul>
  );
}

export const ChatSources = Object.assign(ChatSourcesRoot, {
  Trigger: ChatSourcesTrigger,
  Content: ChatSourcesContent,
  List: ChatSourcesList,
});

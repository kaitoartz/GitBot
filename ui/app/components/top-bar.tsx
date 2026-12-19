"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { IconBrandGithub, IconSettings } from "@tabler/icons-react";
import Logo from "./logo";
import UserChip from "./user-chip";
import { DEFAULT_USER_NAME } from "../lib/user-prefs";
import { t, useLocale, type MessageKey } from "../lib/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Bot } from "../lib/gitbot";
import type { ThreadFull } from "../lib/gitbot";

// Top bar: logo on the left, compact bot/thread switchers on narrow screens,
// then the passed actions and the user chip on the right.
// Presentational only. Pages may pass `actions` (e.g. a theme switch) to
// render immediately left of the user chip; omitted by default.
// The chip shows the generic default until the user sets their own name
// (app-shell wires the stored pref + profile panel via onProfile).
export default function TopBar({
  actions,
  userName = DEFAULT_USER_NAME,
  userPhoto = null,
  onProfile,
  className,
  bots = [],
  threads = [],
  activeBotId,
  activeThreadId,
  onSelectBot,
  onSelectThread,
  onOpenSettings,
  cloudUser,
  cloudRepoName,
  onChangeRepo,
  onCloudLogout,
}: {
  actions?: ReactNode;
  userName?: string;
  userPhoto?: string | null;
  onProfile?: () => void;
  className?: string;
  bots?: Bot[];
  threads?: ThreadFull[];
  activeBotId?: string | null;
  activeThreadId?: string | null;
  onSelectBot?: (id: string) => void;
  onSelectThread?: (id: string) => void;
  onOpenSettings?: () => void;
  cloudUser?: { login: string; id: number; avatarUrl?: string };
  cloudRepoName?: string;
  onChangeRepo?: () => void;
  onCloudLogout?: () => Promise<void>;
}) {
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  return (
    <header className={className ? `topbar ${className}` : "topbar"}>
      <Link href="/" className="logo" aria-label={tr("shell.goWorkspace")}>
        <Logo height={24} />
      </Link>
      <div className="topbar-actions" style={{ gap: 8 }}>
        {(bots.length > 0 || threads.length > 0) && (
          <div className="topbar-compact-switchers">
            {bots.length > 0 && (
              <ListSwitcher
                label={tr("shell.bot")}
                items={bots.map((b) => ({ id: b.id, label: b.name }))}
                value={activeBotId ?? null}
                onSelect={onSelectBot ?? (() => {})}
              />
            )}
            {threads.length > 0 && (
              <ListSwitcher
                label={tr("shell.thread")}
                items={threads.map((thread) => ({ id: thread.id, label: thread.title }))}
                value={activeThreadId ?? null}
                onSelect={onSelectThread ?? (() => {})}
              />
            )}
          </div>
        )}
        {actions}
        {cloudUser && (
          <>
            {cloudRepoName && <span className="cloud-active-repo" title={cloudRepoName}>{cloudRepoName}</span>}
            <Button type="button" className="cloud-topbar-button" onClick={onChangeRepo} aria-label={tr("topbar.changeRepoAria")} title={tr("topbar.changeRepoTitle")}>
              <IconBrandGithub size={16} aria-hidden="true" /><span>{tr("shell.changeRepo")}</span>
            </Button>
            <Button type="button" className="cloud-topbar-button cloud-user-button" onClick={() => void onCloudLogout?.()} aria-label={`${tr("topbar.signOutAria")} ${cloudUser.login}`} title={tr("topbar.signOut")}>
              {cloudUser.avatarUrl ? <img src={cloudUser.avatarUrl} alt="" width={22} height={22} loading="lazy" /> : <span className="cloud-user-initial">{cloudUser.login.slice(0, 1).toUpperCase()}</span>}
              <span>@{cloudUser.login}</span><span className="cloud-signout-label">{tr("shell.logout")}</span>
            </Button>
          </>
        )}
        {onOpenSettings && (
          <Button
            type="button"
            data-slot="companion-switcher"
            onClick={onOpenSettings}
            title={`${tr("shell.settings")} (Ctrl+,)`}
            aria-label={tr("shell.openSettings")}
            style={{ padding: "0 9px" }}
          >
            <IconSettings size={15} stroke={1.8} />
          </Button>
        )}
        {!cloudUser && <UserChip name={userName} photo={userPhoto} onClick={onProfile} />}
      </div>
    </header>
  );
}

type SwitcherItem = { id: string; label: string };

// Dropdown switcher with search + keyboard navigation (arrows move the
// highlight, Enter selects, Escape closes and returns focus to the
// trigger). Selection happens through onSelect; the menu closes after.
function ListSwitcher({
  label,
  items,
  value,
  onSelect,
}: {
  label: string;
  items: SwitcherItem[];
  value: string | null;
  onSelect: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();

  const q = query.trim().toLowerCase();
  const filtered = q
    ? items.filter((it) => it.label.toLowerCase().includes(q) || it.id.toLowerCase().includes(q))
    : items;
  const activeIndex = Math.min(highlight, Math.max(filtered.length - 1, 0));

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setHighlight(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    function escape(ev: KeyboardEvent) {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      setOpen(false);
      (buttonRef.current ?? inputRef.current)?.focus();
    }
    document.addEventListener("keydown", escape);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  function pick(id: string) {
    onSelect(id);
    setOpen(false);
    (buttonRef.current ?? inputRef.current)?.focus();
  }

  function onInputKeyDown(ev: React.KeyboardEvent<HTMLInputElement>) {
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      setHighlight((h) => Math.min(h + 1, Math.max(filtered.length - 1, 0)));
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
    } else if (ev.key === "Enter") {
      ev.preventDefault();
      const hit = filtered[activeIndex];
      if (hit) pick(hit.id);
    }
  }

  return (
    <div style={{ position: "relative", display: "inline-flex" }}>
      <Button
        ref={buttonRef}
        type="button"
        data-slot="companion-switcher"
        aria-label={`${label} ${tr("topbar.switch")}`}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listId : undefined}
        onClick={() => setOpen((o) => !o)}
      >
        {label}
      </Button>
      {open && (
        <>
          <Button type="button" className="menu-scrim" aria-label={tr("topbar.close")} tabIndex={-1} onClick={() => setOpen(false)} />
          <div className="topbar-switcher-panel" data-slot="companion-switcher-menu" role="listbox" aria-label={`${label} ${tr("topbar.list")}`} id={listId}>
            <Input
              ref={inputRef}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setHighlight(0);
              }}
              onKeyDown={onInputKeyDown}
              placeholder={`${tr("shell.search")} ${label.toLowerCase()}`}
              aria-label={`${tr("shell.search")} ${label.toLowerCase()}`}
            />
            {filtered.length === 0 ? (
              <p className="topbar-switcher-empty">{tr("shell.noMatch")}</p>
            ) : (
              filtered.map((item, i) => (
                <Button
                  key={item.id}
                  type="button"
                  role="option"
                  aria-selected={item.id === value}
                  className={i === activeIndex ? "is-highlight" : undefined}
                  onMouseEnter={() => setHighlight(i)}
                  onClick={() => pick(item.id)}
                >
                  {item.label}
                </Button>
              ))
            )}
          </div>
        </>
      )}
    </div>
  );
}

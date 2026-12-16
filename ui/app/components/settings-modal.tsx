"use client";

import { useEffect, useMemo, useState } from "react";
import {
  IconDeviceDesktop,
  IconMoon,
  IconRotateClockwise,
  IconSearch,
  IconSun,
  IconVolume,
  IconX,
} from "@tabler/icons-react";
import { SHORTCUTS, formatShortcut, type ShortcutId } from "../lib/shortcuts";
import { beep, isMuted, requestNotifyPermission, setMuted } from "../lib/notify-sound";

export type SettingsSection = "general" | "appearance" | "shortcuts" | "notifications" | "models";

export type AppearancePrefs = {
  steps: "default" | "verbose";
  theme: "system" | "light" | "dark";
  contrast: "default" | "strong";
  font: string;
  fontSize: string;
  bg: string;
  fg: string;
  accent: string;
};

const APPEARANCE_KEY = "gitbot:appearance-prefs";

export const DEFAULT_APPEARANCE: AppearancePrefs = {
  steps: "default",
  theme: "dark",
  contrast: "default",
  font: "System",
  fontSize: "14px",
  bg: "#070708",
  fg: "#D7D7D7",
  accent: "#E1FC07",
};

export function loadAppearancePrefs(): AppearancePrefs {
  if (typeof window === "undefined") return DEFAULT_APPEARANCE;
  try {
    const raw = localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    return { ...DEFAULT_APPEARANCE, ...(JSON.parse(raw) as Partial<AppearancePrefs>) };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

const FONT_MAP: Record<string, string> = {
  System: 'system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  Inter: '"Inter", system-ui, -apple-system, sans-serif',
  Geist: '"Geist", system-ui, -apple-system, sans-serif',
  Mono: 'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace',
};

export function applyAppearancePrefs(prefs: AppearancePrefs): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.style.setProperty("--gb-user-font", FONT_MAP[prefs.font] ?? FONT_MAP.System);
  root.style.setProperty("--gb-user-font-size", prefs.fontSize);
  root.style.setProperty("--gb-user-accent", prefs.accent);
  root.style.setProperty("--gb-user-bg", prefs.bg);
  root.style.setProperty("--gb-user-fg", prefs.fg);
  root.dataset.gbContrast = prefs.contrast;
  root.dataset.gbSteps = prefs.steps;
  const resolved =
    prefs.theme === "dark" || prefs.theme === "light"
      ? prefs.theme
      : window.matchMedia("(prefers-color-scheme: dark)").matches
        ? "dark"
        : "light";
  root.dataset.theme = resolved;
  root.style.colorScheme = resolved;
  try {
    localStorage.setItem("gitbot-theme", resolved);
  } catch {}
}

const NAV_ITEMS: { id: SettingsSection; label: string; keywords: string }[] = [
  { id: "general", label: "General", keywords: "general workspace view mode console companion" },
  { id: "appearance", label: "Appearance", keywords: "appearance theme dark light contrast font size color accent" },
  { id: "shortcuts", label: "Shortcuts", keywords: "shortcuts keyboard keys ctrl" },
  { id: "notifications", label: "Notifications", keywords: "notifications sound mute uisfx bell desktop" },
  { id: "models", label: "Models", keywords: "models providers magpie routing" },
];

export default function SettingsModal({
  open,
  onClose,
  viewMode,
  onToggleViewMode,
}: {
  open: boolean;
  onClose: () => void;
  viewMode?: "console" | "companion";
  onToggleViewMode?: () => void;
}) {
  const [section, setSection] = useState<SettingsSection>("appearance");
  const [query, setQuery] = useState("");
  const [prefs, setPrefs] = useState<AppearancePrefs>(DEFAULT_APPEARANCE);
  const [muted, setMutedState] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPrefs(loadAppearancePrefs());
    setMutedState(isMuted());
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onKey(ev: KeyboardEvent) {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const filteredNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return NAV_ITEMS;
    return NAV_ITEMS.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.includes(q),
    );
  }, [query]);

  if (!open) return null;

  function updatePref<K extends keyof AppearancePrefs>(key: K, value: AppearancePrefs[K]) {
    setPrefs((prev) => {
      const next = { ...prev, [key]: value };
      try {
        localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
      } catch {}
      applyAppearancePrefs(next);
      return next;
    });
  }

  function resetColors() {
    updatePref("bg", DEFAULT_APPEARANCE.bg);
    updatePref("fg", DEFAULT_APPEARANCE.fg);
    updatePref("accent", DEFAULT_APPEARANCE.accent);
  }

  function toggleMute() {
    const next = !muted;
    setMutedState(next);
    setMuted(next);
    if (!next) {
      void requestNotifyPermission();
      beep("done");
    }
  }

  return (
    <div
      className="gb-settings-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="gb-settings-shell">
        <aside className="gb-settings-nav">
          <div className="gb-settings-search">
            <IconSearch size={14} stroke={1.8} aria-hidden="true" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
            />
          </div>

          <div className="gb-settings-nav-group">
            <span className="gb-settings-nav-heading">Settings</span>
            {filteredNav.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`gb-settings-nav-item${section === item.id ? " is-active" : ""}`}
                onClick={() => setSection(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </aside>

        <main className="gb-settings-main">
          <button
            type="button"
            className="gb-settings-close"
            onClick={onClose}
            aria-label="Close settings"
            title="Close (Esc)"
          >
            <IconX size={18} stroke={1.8} />
          </button>

          {section === "appearance" && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>Appearance</h2>
                <p>Configure the agent&apos;s visual theme and display preferences.</p>
              </header>

              <section className="gb-settings-section">
                <h3>Chat</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">Conversation steps</span>
                      <span className="gb-settings-row-desc">
                        Choose how much detail is shown during a conversation.
                      </span>
                    </div>
                    <div className="gb-segmented">
                      <button
                        type="button"
                        className={prefs.steps === "default" ? "is-active" : ""}
                        onClick={() => updatePref("steps", "default")}
                      >
                        Default
                      </button>
                      <button
                        type="button"
                        className={prefs.steps === "verbose" ? "is-active" : ""}
                        onClick={() => updatePref("steps", "verbose")}
                      >
                        Verbose
                      </button>
                    </div>
                  </div>
                </div>
              </section>

              <section className="gb-settings-section">
                <h3>Appearance</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">Theme</span>
                    <div className="gb-segmented gb-segmented--icons">
                      <button
                        type="button"
                        className={prefs.theme === "system" ? "is-active" : ""}
                        onClick={() => updatePref("theme", "system")}
                        title="System"
                        aria-label="System theme"
                      >
                        <IconDeviceDesktop size={15} stroke={1.7} />
                      </button>
                      <button
                        type="button"
                        className={prefs.theme === "light" ? "is-active" : ""}
                        onClick={() => updatePref("theme", "light")}
                        title="Light"
                        aria-label="Light theme"
                      >
                        <IconSun size={15} stroke={1.7} />
                      </button>
                      <button
                        type="button"
                        className={prefs.theme === "dark" ? "is-active" : ""}
                        onClick={() => updatePref("theme", "dark")}
                        title="Dark"
                        aria-label="Dark theme"
                      >
                        <IconMoon size={15} stroke={1.7} />
                      </button>
                    </div>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">Contrast</span>
                    <div className="gb-segmented">
                      <button
                        type="button"
                        className={prefs.contrast === "default" ? "is-active" : ""}
                        onClick={() => updatePref("contrast", "default")}
                      >
                        Default
                      </button>
                      <button
                        type="button"
                        className={prefs.contrast === "strong" ? "is-active" : ""}
                        onClick={() => updatePref("contrast", "strong")}
                      >
                        Strong
                      </button>
                    </div>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">Font</span>
                    <select
                      className="gb-settings-select"
                      value={prefs.font}
                      onChange={(e) => updatePref("font", e.target.value)}
                      aria-label="Font family"
                    >
                      <option value="System">System Sans</option>
                      <option value="Inter">Inter</option>
                      <option value="Geist">Geist</option>
                      <option value="Mono">Monospace</option>
                    </select>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">Font size</span>
                    <select
                      className="gb-settings-select"
                      value={prefs.fontSize}
                      onChange={(e) => updatePref("fontSize", e.target.value)}
                      aria-label="Font size"
                    >
                      <option value="13px">13px</option>
                      <option value="14px">14px</option>
                      <option value="15px">15px</option>
                      <option value="16px">16px</option>
                    </select>
                  </div>
                </div>
              </section>

              <section className="gb-settings-section">
                <h3>Dark Theme</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">Preset</span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <button
                        type="button"
                        className="gb-settings-icon-btn"
                        onClick={resetColors}
                        title="Reset theme colors"
                        aria-label="Reset theme colors"
                      >
                        <IconRotateClockwise size={14} stroke={1.8} />
                      </button>
                      <span className="gb-settings-pill-static">Default Dark</span>
                    </div>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">Background</span>
                    <label className="gb-color-pill">
                      <input
                        type="color"
                        value={prefs.bg}
                        onChange={(e) => updatePref("bg", e.target.value.toUpperCase())}
                      />
                      <span>{prefs.bg.toUpperCase()}</span>
                    </label>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">Foreground</span>
                    <label className="gb-color-pill">
                      <input
                        type="color"
                        value={prefs.fg}
                        onChange={(e) => updatePref("fg", e.target.value.toUpperCase())}
                      />
                      <span>{prefs.fg.toUpperCase()}</span>
                    </label>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">Accent</span>
                    <label className="gb-color-pill">
                      <input
                        type="color"
                        value={prefs.accent}
                        onChange={(e) => updatePref("accent", e.target.value.toUpperCase())}
                      />
                      <span>{prefs.accent.toUpperCase()}</span>
                    </label>
                  </div>
                </div>
              </section>
            </div>
          )}

          {section === "general" && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>General</h2>
                <p>Core workspace layout and agent defaults.</p>
              </header>

              <section className="gb-settings-section">
                <h3>Workspace</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">Layout mode</span>
                      <span className="gb-settings-row-desc">
                        Switch between full Console sidebars and focused Companion chat.
                      </span>
                    </div>
                    {onToggleViewMode ? (
                      <div className="gb-segmented">
                        <button
                          type="button"
                          className={viewMode !== "companion" ? "is-active" : ""}
                          onClick={() => viewMode === "companion" && onToggleViewMode()}
                        >
                          Console
                        </button>
                        <button
                          type="button"
                          className={viewMode === "companion" ? "is-active" : ""}
                          onClick={() => viewMode !== "companion" && onToggleViewMode()}
                        >
                          Companion
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              </section>
            </div>
          )}

          {section === "notifications" && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>Notifications</h2>
                <p>Audio feedback powered by uisfx and desktop alerts.</p>
              </header>

              <section className="gb-settings-section">
                <h3>Sound &amp; Alerts</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">Sound effects</span>
                      <span className="gb-settings-row-desc">
                        Play subtle audio cues when a turn finishes or needs approval.
                      </span>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={!muted}
                      className={`gb-switch${!muted ? " is-on" : ""}`}
                      onClick={toggleMute}
                    >
                      <span className="gb-switch-thumb" />
                    </button>
                  </div>

                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">Test sound</span>
                      <span className="gb-settings-row-desc">Preview the uisfx minimal pack cue.</span>
                    </div>
                    <button
                      type="button"
                      className="gb-settings-pill-btn"
                      onClick={() => beep("done")}
                    >
                      <IconVolume size={14} stroke={1.8} />
                      Play
                    </button>
                  </div>
                </div>
              </section>
            </div>
          )}

          {section === "shortcuts" && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>Shortcuts</h2>
                <p>Keyboard shortcuts active across GitBot.</p>
              </header>

              <section className="gb-settings-section">
                <div className="gb-settings-card">
                  {(Object.keys(SHORTCUTS) as ShortcutId[]).map((id) => (
                    <div key={id} className="gb-settings-row">
                      <span className="gb-settings-row-label">{SHORTCUTS[id].label}</span>
                      <kbd className="gb-settings-kbd">{formatShortcut(id)}</kbd>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {section === "models" && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>Models</h2>
                <p>Local provider icons and Magpie routing groups are active.</p>
              </header>

              <section className="gb-settings-section">
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">Provider icons</span>
                      <span className="gb-settings-row-desc">
                        Cached locally in /providers/ for instant offline rendering.
                      </span>
                    </div>
                    <span className="gb-settings-pill-static">16 cached</span>
                  </div>
                </div>
              </section>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

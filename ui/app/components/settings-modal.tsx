"use client";

import { useEffect, useMemo, useState } from "react";
import {
  IconAlertTriangle,
  IconCircleCheck,
  IconDeviceDesktop,
  IconKey,
  IconMoon,
  IconPlugConnected,
  IconRefresh,
  IconRotateClockwise,
  IconSearch,
  IconShieldLock,
  IconSun,
  IconTrash,
  IconVolume,
  IconX,
} from "@tabler/icons-react";
import { SHORTCUTS, formatShortcut, type ShortcutId } from "../lib/shortcuts";
import { beep, isMuted, requestNotifyPermission, setMuted } from "../lib/notify-sound";
import {
  deleteCloudKeys,
  getCloudKeys,
  getProviderCatalog,
  getProviders,
  saveCloudKey,
  type ProviderPreset,
} from "../lib/api";
import { setLocale, t, useLocale, type MessageKey } from "../lib/locale";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export type SettingsSection =
  | "general"
  | "appearance"
  | "shortcuts"
  | "notifications"
  | "models"
  | "providers";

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

const NAV_ITEMS: { id: SettingsSection; labelKey: MessageKey; keywords: string }[] = [
  { id: "general", labelKey: "nav.general", keywords: "general workspace view mode console companion responsive layout idioma language" },
  { id: "appearance", labelKey: "nav.appearance", keywords: "appearance theme dark light contrast font size color accent apariencia tema design system" },
  { id: "shortcuts", labelKey: "nav.shortcuts", keywords: "shortcuts keyboard keys ctrl atajos" },
  { id: "notifications", labelKey: "nav.notifications", keywords: "notifications sound mute uisfx bell desktop notificaciones sonido" },
  { id: "models", labelKey: "nav.models", keywords: "models providers magpie routing modelos" },
  { id: "providers", labelKey: "nav.providers", keywords: "providers api keys byok claves proveedores conecta cloud anthropic openai" },
];

export default function SettingsModal({
  open,
  onClose,
  cloudMode = false,
}: {
  open: boolean;
  onClose: () => void;
  /** Cloud BYOK is only available inside a cloud workspace. */
  cloudMode?: boolean;
}) {
  const [section, setSection] = useState<SettingsSection>("appearance");
  const [query, setQuery] = useState("");
  const [prefs, setPrefs] = useState<AppearancePrefs>(DEFAULT_APPEARANCE);
  const [muted, setMutedState] = useState(false);
  const [providers, setProviders] = useState<ProviderPreset[] | null>(null);
  const [connectedIds, setConnectedIds] = useState<string[]>([]);
  const [providerKeys, setProviderKeys] = useState<Record<string, string>>({});
  const [providersError, setProvidersError] = useState<string | null>(null);
  const [providersNotice, setProvidersNotice] = useState<string | null>(null);
  const [savingProvider, setSavingProvider] = useState<string | null>(null);
  const [removingKeys, setRemovingKeys] = useState(false);
  const [providersReload, setProvidersReload] = useState(0);
  const [customId, setCustomId] = useState("");
  const [customBaseURL, setCustomBaseURL] = useState("");
  const [customKey, setCustomKey] = useState("");
  const locale = useLocale();
  const tr = (key: MessageKey) => t(locale, key);

  useEffect(() => {
    if (!open) return;
    setPrefs(loadAppearancePrefs());
    setMutedState(isMuted());
  }, [open]);

  useEffect(() => {
    if (!open || !cloudMode || section !== "providers") return;
    let alive = true;
    setProvidersError(null);
    Promise.allSettled([getProviderCatalog(), getProviders(), getCloudKeys()]).then(
      ([catalogResult, providerResult, keyResult]) => {
        if (!alive) return;
        const errors: string[] = [];
        const catalog =
          catalogResult.status === "fulfilled" ? catalogResult.value.providers ?? [] : [];
        if (catalog.length) {
          setProviders(catalog);
        } else if (providerResult.status === "fulfilled") {
          setProviders(
            providerResult.value.providers.map((p) => ({
              id: p.id,
              label: p.label ?? p.id,
              baseURL: p.baseURL,
            })),
          );
        } else {
          setProviders((current) => current ?? []);
          const reason =
            catalogResult.status === "rejected" ? catalogResult.reason : providerResult.reason;
          errors.push(
            reason instanceof Error
              ? reason.message
              : tr("providers.errorLoad"),
          );
        }
        if (keyResult.status === "fulfilled") {
          setConnectedIds(keyResult.value.providers);
        } else {
          errors.push(
            keyResult.reason instanceof Error
              ? keyResult.reason.message
              : tr("providers.errorLoadConnected"),
          );
        }
        if (errors.length) setProvidersError(errors.join(" · "));
      },
    );
    return () => {
      alive = false;
    };
  }, [open, cloudMode, section, providersReload, locale]);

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

  const navItems = useMemo(
    () => NAV_ITEMS.filter((item) => item.id !== "providers" || cloudMode),
    [cloudMode],
  );

  const filteredNav = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return navItems;
    return navItems.filter(
      (item) =>
        t(locale, item.labelKey).toLowerCase().includes(q) || item.keywords.includes(q),
    );
  }, [query, navItems, locale]);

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

  async function saveProviderKey(provider: ProviderPreset) {
    const id = provider.id;
    const key = (providerKeys[id] ?? "").trim();
    if (!key || savingProvider || removingKeys) return;
    setSavingProvider(id);
    setProvidersError(null);
    setProvidersNotice(null);
    // Write-only: drop the typed value from the input as soon as it is sent.
    setProviderKeys((prev) => ({ ...prev, [id]: "" }));
    try {
      const result = await saveCloudKey(id, key);
      setConnectedIds(result.providers ?? []);
      setProvidersNotice(`${tr("providers.saved")} ${provider.label ?? id}.`);
    } catch (error) {
      setProviderKeys((prev) => ({ ...prev, [id]: key }));
      setProvidersError(error instanceof Error ? error.message : tr("providers.errorSave"));
    } finally {
      setSavingProvider(null);
    }
  }

  async function saveCustomProvider() {
    const id = customId.trim();
    const key = customKey.trim();
    if (!id || !key || savingProvider || removingKeys) return;
    if (!/^[a-z0-9][a-z0-9._-]{0,63}$/i.test(id)) {
      setProvidersError(tr("providers.invalidId"));
      return;
    }
    setSavingProvider("__custom__");
    setProvidersError(null);
    setProvidersNotice(null);
    setCustomKey("");
    try {
      // The current write-only endpoint stores the key map; baseURL is kept
      // in the form for OpenAI-compatible setups and not sent as a secret.
      const result = await saveCloudKey(id, key);
      setConnectedIds(result.providers ?? []);
      setProvidersNotice(`${tr("providers.saved")} ${id}.`);
    } catch (error) {
      setCustomKey(key);
      setProvidersError(error instanceof Error ? error.message : tr("providers.errorSave"));
    } finally {
      setSavingProvider(null);
    }
  }

  async function removeAllProviderKeys() {
    if (savingProvider || removingKeys) return;
    if (!window.confirm("¿Eliminar todas las claves de proveedores conectadas? Esta acción no se puede deshacer.")) {
      return;
    }
    setRemovingKeys(true);
    setProvidersError(null);
    setProvidersNotice(null);
    try {
      const result = await deleteCloudKeys();
      setConnectedIds(result.providers ?? []);
      setProviderKeys({});
      setProvidersNotice(tr("providers.deleted"));
    } catch (error) {
      setProvidersError(error instanceof Error ? error.message : tr("providers.errorDelete"));
    } finally {
      setRemovingKeys(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        showCloseButton={false}
        className="gb-settings-dialog w-auto max-w-none gap-0 rounded-none bg-transparent p-0 ring-0 sm:max-w-none"
      >
        <DialogTitle className="sr-only">{tr("settings.title")}</DialogTitle>
        <div className="gb-settings-shell">
        <aside className="gb-settings-nav">
          <div className="gb-settings-search">
            <IconSearch size={14} stroke={1.8} aria-hidden="true" />
            <Input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={tr("settings.search")}
              aria-label={tr("settings.search")}
            />
          </div>

          <div className="gb-settings-nav-group">
            <span className="gb-settings-nav-heading">{tr("settings.heading")}</span>
            {filteredNav.map((item) => (
              <Button
                key={item.id}
                type="button"
                className={`gb-settings-nav-item${section === item.id ? " is-active" : ""}`}
                onClick={() => setSection(item.id)}
                aria-current={section === item.id ? "page" : undefined}
              >
                {tr(item.labelKey)}
              </Button>
            ))}
          </div>
        </aside>

        <main className="gb-settings-main">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button
                    type="button"
                    className="gb-settings-close"
                    onClick={onClose}
                    aria-label={tr("settings.close")}
                  />
                }
              >
                <IconX size={18} stroke={1.8} />
              </TooltipTrigger>
              <TooltipContent>{tr("settings.close")}</TooltipContent>
            </Tooltip>
          </TooltipProvider>

          {section === "appearance" && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>{tr("appearance.title")}</h2>
                <p>{tr("appearance.desc")}</p>
              </header>

              <section className="gb-settings-section">
                <h3>{tr("appearance.chat")}</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">{tr("appearance.steps")}</span>
                      <span className="gb-settings-row-desc">
                        {tr("appearance.stepsDesc")}
                      </span>
                    </div>
                    <Tabs
                      value={prefs.steps}
                      onValueChange={(value) => {
                        if (value === "default" || value === "verbose") {
                          updatePref("steps", value);
                        }
                      }}
                    >
                      <TabsList className="gb-segmented">
                        <TabsTrigger
                          value="default"
                          className={prefs.steps === "default" ? "is-active" : ""}
                        >
                          {tr("appearance.default")}
                        </TabsTrigger>
                        <TabsTrigger
                          value="verbose"
                          className={prefs.steps === "verbose" ? "is-active" : ""}
                        >
                          {tr("appearance.verbose")}
                        </TabsTrigger>
                      </TabsList>
                    </Tabs>
                  </div>
                </div>
              </section>

              <section className="gb-settings-section">
                <h3>{tr("appearance.section")}</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">{tr("appearance.theme")}</span>
                    <div className="gb-segmented gb-segmented--icons">
                      <Button
                        type="button"
                        className={prefs.theme === "system" ? "is-active" : ""}
                        onClick={() => updatePref("theme", "system")}
                        title="System"
                        aria-label="System theme"
                      >
                        <IconDeviceDesktop size={15} stroke={1.7} />
                      </Button>
                      <Button
                        type="button"
                        className={prefs.theme === "light" ? "is-active" : ""}
                        onClick={() => updatePref("theme", "light")}
                        title="Light"
                        aria-label="Light theme"
                      >
                        <IconSun size={15} stroke={1.7} />
                      </Button>
                      <Button
                        type="button"
                        className={prefs.theme === "dark" ? "is-active" : ""}
                        onClick={() => updatePref("theme", "dark")}
                        title="Dark"
                        aria-label="Dark theme"
                      >
                        <IconMoon size={15} stroke={1.7} />
                      </Button>
                    </div>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">{tr("appearance.contrast")}</span>
                    <div className="gb-segmented">
                      <Button
                        type="button"
                        className={prefs.contrast === "default" ? "is-active" : ""}
                        onClick={() => updatePref("contrast", "default")}
                      >
                        {tr("appearance.default")}
                      </Button>
                      <Button
                        type="button"
                        className={prefs.contrast === "strong" ? "is-active" : ""}
                        onClick={() => updatePref("contrast", "strong")}
                      >
                        {tr("appearance.strong")}
                      </Button>
                    </div>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">{tr("appearance.font")}</span>
                    <Select
                      value={prefs.font}
                      onValueChange={(value) => {
                        if (typeof value === "string") updatePref("font", value);
                      }}
                    >
                      <SelectTrigger className="gb-settings-select" aria-label="Font family">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="System">System Sans</SelectItem>
                          <SelectItem value="Inter">Inter</SelectItem>
                          <SelectItem value="Geist">Geist</SelectItem>
                          <SelectItem value="Mono">Monospace</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">{tr("appearance.fontSize")}</span>
                    <Select
                      value={prefs.fontSize}
                      onValueChange={(value) => {
                        if (typeof value === "string") updatePref("fontSize", value);
                      }}
                    >
                      <SelectTrigger className="gb-settings-select" aria-label="Font size">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectGroup>
                          <SelectItem value="13px">13px</SelectItem>
                          <SelectItem value="14px">14px</SelectItem>
                          <SelectItem value="15px">15px</SelectItem>
                          <SelectItem value="16px">16px</SelectItem>
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </section>

              <section className="gb-settings-section">
                <h3>{tr("appearance.darkTheme")}</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">{tr("appearance.preset")}</span>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                      <Button
                        type="button"
                        className="gb-settings-icon-btn"
                        onClick={resetColors}
                        title={tr("appearance.reset")}
                        aria-label={tr("appearance.reset")}
                      >
                        <IconRotateClockwise size={14} stroke={1.8} />
                      </Button>
                      <span className="gb-settings-pill-static">{tr("appearance.defaultDark")}</span>
                    </div>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">{tr("appearance.background")}</span>
                    <label className="gb-color-pill">
                      <Input
                        type="color"
                        value={prefs.bg}
                        onChange={(e) => updatePref("bg", e.target.value.toUpperCase())}
                      />
                      <span>{prefs.bg.toUpperCase()}</span>
                    </label>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">{tr("appearance.foreground")}</span>
                    <label className="gb-color-pill">
                      <Input
                        type="color"
                        value={prefs.fg}
                        onChange={(e) => updatePref("fg", e.target.value.toUpperCase())}
                      />
                      <span>{prefs.fg.toUpperCase()}</span>
                    </label>
                  </div>

                  <div className="gb-settings-row">
                    <span className="gb-settings-row-label">{tr("appearance.accent")}</span>
                    <label className="gb-color-pill">
                      <Input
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
                <h2>{tr("general.title")}</h2>
                <p>{tr("general.desc")}</p>
              </header>

              <section className="gb-settings-section">
                <h3>{tr("general.workspace")}</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">{tr("general.layout")}</span>
                      <span className="gb-settings-row-desc">
                        {tr("general.layoutDesc")}
                      </span>
                    </div>
                    <span className="gb-settings-pill-static">{tr("general.automatic")}</span>
                  </div>
                </div>
              </section>

              <section className="gb-settings-section">
                <h3>{tr("general.language")}</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">{tr("general.language")}</span>
                      <span className="gb-settings-row-desc">{tr("general.languageDesc")}</span>
                    </div>
                    <div className="gb-segmented" role="radiogroup" aria-label={tr("general.language")}>
                      <Button
                        type="button"
                        role="radio"
                        aria-checked={locale === "es"}
                        className={locale === "es" ? "is-active" : ""}
                        onClick={() => setLocale("es")}
                      >
                        {tr("language.es")}
                      </Button>
                      <Button
                        type="button"
                        role="radio"
                        aria-checked={locale === "en"}
                        className={locale === "en" ? "is-active" : ""}
                        onClick={() => setLocale("en")}
                      >
                        {tr("language.en")}
                      </Button>
                    </div>
                  </div>
                </div>
              </section>
            </div>
          )}

          {section === "notifications" && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>{tr("notifications.title")}</h2>
                <p>{tr("notifications.desc")}</p>
              </header>

              <section className="gb-settings-section">
                <h3>{tr("notifications.section")}</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">{tr("notifications.sound")}</span>
                      <span className="gb-settings-row-desc">
                        {tr("notifications.soundDesc")}
                      </span>
                    </div>
                    <Switch
                      checked={!muted}
                      onCheckedChange={() => toggleMute()}
                      aria-label={tr("notifications.sound")}
                    />
                  </div>

                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">{tr("notifications.test")}</span>
                      <span className="gb-settings-row-desc">{tr("notifications.testDesc")}</span>
                    </div>
                    <Button
                      type="button"
                      className="gb-settings-pill-btn"
                      onClick={() => beep("done")}
                    >
                      <IconVolume size={14} stroke={1.8} />
                      {tr("notifications.play")}
                    </Button>
                  </div>
                </div>
              </section>

              <section className="gb-settings-section">
                <h3>Design System</h3>
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <div className="gb-settings-row-title">Gamagitos Design System</div>
                      <div className="gb-settings-row-desc">
                        Tokens, componentes, estados y contrato visual en vivo (/design-system).
                      </div>
                    </div>
                    <a
                      href="/design-system"
                      className="gb-settings-pill-btn"
                      style={{ textDecoration: "none" }}
                    >
                      Abrir →
                    </a>
                  </div>
                </div>
              </section>
            </div>
          )}

          {section === "shortcuts" && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>{tr("shortcuts.title")}</h2>
                <p>{tr("shortcuts.desc")}</p>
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
                <h2>{tr("models.title")}</h2>
                <p>{tr("models.desc")}</p>
              </header>

              <section className="gb-settings-section">
                <div className="gb-settings-card">
                  <div className="gb-settings-row">
                    <div className="gb-settings-row-copy">
                      <span className="gb-settings-row-label">{tr("models.icons")}</span>
                      <span className="gb-settings-row-desc">
                        {tr("models.iconsDesc")}
                      </span>
                    </div>
                    <span className="gb-settings-pill-static">{tr("models.cached")}</span>
                  </div>
                </div>
              </section>
            </div>
          )}

          {section === "providers" && cloudMode && (
            <div className="gb-settings-pane">
              <header className="gb-settings-header">
                <h2>{tr("providers.title")}</h2>
                <p>{tr("providers.desc")}</p>
              </header>

              <section className="gb-settings-section gb-providers-section">
                <div className="gb-providers-title-row">
                  <div>
                    <h3>{tr("providers.connect")}</h3>
                    <p className="gb-providers-hint">
                      <IconShieldLock size={13} stroke={1.9} aria-hidden="true" />
                      {tr("providers.hint")}
                    </p>
                  </div>
                  <Button
                    type="button"
                    className="gb-settings-icon-btn"
                    onClick={() => setProvidersReload((n) => n + 1)}
                    aria-label={tr("providers.reload")}
                    title={tr("providers.reload")}
                    disabled={savingProvider !== null || removingKeys}
                  >
                    <IconRefresh size={14} stroke={1.8} aria-hidden="true" />
                  </Button>
                </div>

                {providersError && (
                  <p className="gb-providers-alert" role="alert">
                    <IconAlertTriangle size={14} stroke={1.9} aria-hidden="true" />
                    {providersError}
                  </p>
                )}
                {providersNotice && (
                  <p className="gb-providers-notice" role="status">
                    <IconCircleCheck size={14} stroke={2} aria-hidden="true" />
                    {providersNotice}
                  </p>
                )}

                {providers === null ? (
                  <div className="gb-settings-card">
                    <div className="gb-settings-row">
                      <span className="gb-settings-row-desc" role="status">{tr("providers.loading")}</span>
                    </div>
                  </div>
                ) : providers.length === 0 ? (
                  <div className="gb-settings-card">
                    <div className="gb-settings-row">
                      <span className="gb-settings-row-desc">{tr("providers.empty")}</span>
                    </div>
                  </div>
                ) : (
                  <div className="gb-providers-grid">
                    {providers.map((provider) => {
                      const id = provider.id;
                      const label = provider.label ?? id;
                      const connected = connectedIds.includes(id);
                      const inputId = `provider-key-${id}`;
                      const saving = savingProvider === id;
                      const value = providerKeys[id] ?? "";
                      const disabled = savingProvider !== null || removingKeys;
                      return (
                        <article
                          key={id}
                          className={`gb-settings-card gb-provider-card${connected ? " is-connected" : ""}`}
                          aria-label={label}
                        >
                          <div className="gb-settings-row gb-provider-head">
                            <div className="gb-provider-identity">
                              <span className="gb-provider-icon" aria-hidden="true">
                                <IconKey size={16} stroke={1.8} />
                              </span>
                              <div className="gb-settings-row-copy">
                                <span className="gb-settings-row-label">{label}</span>
                                <span className="gb-settings-row-desc">{id}</span>
                              </div>
                            </div>
                            {connected && (
                              <Badge variant="secondary" className="gb-provider-badge">
                                <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
                                {tr("providers.connected")}
                              </Badge>
                            )}
                          </div>
                          <div className="gb-provider-form">
                            <label className="gb-provider-label" htmlFor={inputId}>
                              {tr("providers.apiKey")}
                            </label>
                            <div className="gb-provider-controls">
                              <Input
                                id={inputId}
                                className="gb-provider-input"
                                type="password"
                                autoComplete="new-password"
                                autoCapitalize="off"
                                spellCheck={false}
                                placeholder={
                                  connected
                                    ? tr("providers.replace")
                                    : tr("providers.placeholder")
                                }
                                value={value}
                                onChange={(event) =>
                                  setProviderKeys((prev) => ({ ...prev, [id]: event.target.value }))
                                }
                                disabled={disabled}
                                aria-label={`${tr("providers.apiKey")} · ${label}`}
                              />
                              <Button
                                type="button"
                                className="gb-provider-save"
                                onClick={() => void saveProviderKey(provider)}
                                disabled={disabled || !value.trim()}
                              >
                                <IconPlugConnected size={14} stroke={1.9} aria-hidden="true" />
                                {saving ? tr("providers.saving") : tr("providers.save")}
                              </Button>
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}

                <article
                  className={`gb-settings-card gb-provider-card gb-provider-custom${
                    connectedIds.includes(customId.trim()) ? " is-connected" : ""
                  }`}
                  aria-label={tr("providers.custom")}
                >
                  <div className="gb-settings-row gb-provider-head">
                    <div className="gb-provider-identity">
                      <span className="gb-provider-icon" aria-hidden="true">
                        <IconPlugConnected size={16} stroke={1.8} />
                      </span>
                      <div className="gb-settings-row-copy">
                        <span className="gb-settings-row-label">{tr("providers.custom")}</span>
                        <span className="gb-settings-row-desc">
                          {tr("providers.customDesc")}
                        </span>
                      </div>
                    </div>
                    {connectedIds.includes(customId.trim()) && (
                      <Badge variant="secondary" className="gb-provider-badge">
                        <IconCircleCheck size={13} stroke={2} aria-hidden="true" />
                        {tr("providers.connected")}
                      </Badge>
                    )}
                  </div>
                  <div className="gb-provider-form">
                    <div className="gb-provider-custom-grid">
                      <div>
                        <label className="gb-provider-label" htmlFor="provider-custom-id">
                          {tr("providers.customId")}
                        </label>
                        <Input
                          id="provider-custom-id"
                          className="gb-provider-input"
                          value={customId}
                          onChange={(event) => setCustomId(event.target.value)}
                          placeholder="ollama"
                          disabled={savingProvider !== null || removingKeys}
                        />
                      </div>
                      <div>
                        <label className="gb-provider-label" htmlFor="provider-custom-base">
                          {tr("providers.customBase")}
                        </label>
                        <Input
                          id="provider-custom-base"
                          className="gb-provider-input"
                          value={customBaseURL}
                          onChange={(event) => setCustomBaseURL(event.target.value)}
                          placeholder="http://localhost:11434/v1"
                          disabled={savingProvider !== null || removingKeys}
                        />
                      </div>
                    </div>
                    <label className="gb-provider-label" htmlFor="provider-custom-key">
                      {tr("providers.customKey")}
                    </label>
                    <div className="gb-provider-controls">
                      <Input
                        id="provider-custom-key"
                        className="gb-provider-input"
                        type="password"
                        autoComplete="new-password"
                        autoCapitalize="off"
                        spellCheck={false}
                        placeholder={tr("providers.placeholder")}
                        value={customKey}
                        onChange={(event) => setCustomKey(event.target.value)}
                        disabled={savingProvider !== null || removingKeys}
                        aria-label={`${tr("providers.customKey")} · ${tr("providers.custom")}`}
                      />
                      <Button
                        type="button"
                        className="gb-provider-save"
                        onClick={() => void saveCustomProvider()}
                        disabled={
                          savingProvider !== null ||
                          removingKeys ||
                          !customId.trim() ||
                          !customKey.trim()
                        }
                      >
                        <IconPlugConnected size={14} stroke={1.9} aria-hidden="true" />
                        {savingProvider === "__custom__" ? tr("providers.saving") : tr("providers.save")}
                      </Button>
                    </div>
                  </div>
                </article>

                {connectedIds.length > 0 && (
                  <Card className="gb-settings-card gb-providers-connected">
                    <div className="gb-settings-row">
                      <div className="gb-settings-row-copy">
                        <span className="gb-settings-row-label">{tr("providers.connectedTitle")}</span>
                        <span className="gb-provider-ids" aria-label={tr("providers.connectedTitle")}>
                          {connectedIds.map((id) => (
                            <code key={id}>{id}</code>
                          ))}
                        </span>
                      </div>
                      <Button
                        type="button"
                        className="gb-provider-danger"
                        onClick={() => void removeAllProviderKeys()}
                        disabled={savingProvider !== null || removingKeys}
                      >
                        <IconTrash size={14} stroke={1.9} aria-hidden="true" />
                        {removingKeys ? tr("providers.deleting") : tr("providers.delete")}
                      </Button>
                    </div>
                  </Card>
                )}
              </section>
            </div>
          )}
        </main>
        </div>
      </DialogContent>
    </Dialog>
  );
}

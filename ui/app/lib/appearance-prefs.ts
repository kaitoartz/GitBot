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

export const APPEARANCE_KEY = "gitbot:appearance-prefs";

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

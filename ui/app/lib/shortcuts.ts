export type ShortcutId =
  | "focusComposer"
  | "promptHistory"
  | "copyLastCode"
  | "newThread"
  | "toggleCompanion"
  | "searchBots"
  | "searchThreads"
  | "openModelPicker"
  | "cheatSheet";

export const SHORTCUTS: Record<ShortcutId, { mac: string; win: string; label: string }> = {
  focusComposer:   { mac: "⌘K",    win: "Ctrl K",       label: "Focus composer"     },
  promptHistory:   { mac: "⌘⇧P",  win: "Ctrl Shift P", label: "Prompt history"     },
  copyLastCode:    { mac: "⌘⇧C",  win: "Ctrl Shift C", label: "Copy last code"     },
  newThread:       { mac: "⌘N",    win: "Ctrl N",       label: "New thread"         },
  toggleCompanion: { mac: "⌘\\",  win: "Ctrl \\",      label: "Toggle Companion"   },
  searchBots:      { mac: "⌘⇧B",  win: "Ctrl Shift B", label: "Search bots"        },
  searchThreads:   { mac: "⌘⇧T",  win: "Ctrl Shift T", label: "Search threads"     },
  openModelPicker: { mac: "⌘M",    win: "Ctrl M",       label: "Open model picker"  },
  cheatSheet:      { mac: "?",     win: "?",            label: "Keyboard shortcuts" },
};

export function isMac(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform ?? navigator.userAgent);
}

export function formatShortcut(id: ShortcutId): string {
  const s = SHORTCUTS[id];
  return isMac() ? s.mac : s.win;
}
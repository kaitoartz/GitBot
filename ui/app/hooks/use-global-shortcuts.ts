"use client";

import { useEffect } from "react";
import { type ShortcutId, isMac } from "../lib/shortcuts";

function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return false;
}

type ShortcutMatch = {
  meta: boolean;
  shift: boolean;
  key: string;
};

const MATCHERS: Record<ShortcutId, ShortcutMatch> = {
  focusComposer:   { meta: true,  shift: false, key: "k"          },
  promptHistory:   { meta: true,  shift: true,  key: "p"          },
  copyLastCode:    { meta: true,  shift: true,  key: "c"          },
  newThread:       { meta: true,  shift: false, key: "n"          },
  toggleCompanion: { meta: true,  shift: false, key: "\\"         },
  searchBots:      { meta: true,  shift: true,  key: "b"          },
  searchThreads:   { meta: true,  shift: true,  key: "t"          },
  openModelPicker: { meta: true,  shift: false, key: "m"          },
  cheatSheet:      { meta: false, shift: false, key: "?"          },
};

export default function useGlobalShortcuts(
  handlers: Partial<Record<ShortcutId, () => void>>,
  enabled = true,
): void {
  useEffect(() => {
    function onKeyDown(ev: KeyboardEvent) {
      const mac = isMac();
      const metaDown = mac ? ev.metaKey : ev.ctrlKey;

      for (const [rawId, handler] of Object.entries(handlers) as [ShortcutId, (() => void) | undefined][]) {
        if (!handler) continue;

        // When disabled, only cheatSheet fires.
        if (!enabled && rawId !== "cheatSheet") continue;

        const m = MATCHERS[rawId];

        // focusComposer fires even inside editable elements.
        if (rawId !== "focusComposer" && isEditable(ev.target)) continue;

        const metaMatch = m.meta ? metaDown : !metaDown;
        const shiftMatch = m.shift ? ev.shiftKey : !ev.shiftKey;
        const keyMatch = ev.key.toLowerCase() === m.key.toLowerCase();

        if (metaMatch && shiftMatch && keyMatch) {
          ev.preventDefault();
          handler();
          return;
        }
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers, enabled]);
}
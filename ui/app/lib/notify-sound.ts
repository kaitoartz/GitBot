// Notification sounds + system notifications for bot status powered by uisfx.
//
// - Sound plays whether the tab is visible or hidden; the mute toggle
//   (bell button in the composer) is the only off switch, persisted in
//   localStorage.
// - The system notification (Windows toast) fires only while the tab is
//   hidden — watching the chat is its own notification.

import { createUISFX, type CueName, type UISFXPlayer } from "uisfx";

const MUTE_KEY = "gitbot-notify-mute";

let player: UISFXPlayer | null = null;
let unlocked = false;

function getPlayer(): UISFXPlayer | null {
  if (typeof window === "undefined") return null;
  if (!player) {
    player = createUISFX({
      pack: "minimal",
      volume: 0.7,
      preferences: { key: "gitbot:sound" },
    });
  }
  return player;
}

// Unlock Web Audio on the first trusted user interaction of the session.
if (typeof window !== "undefined") {
  const unlock = () => {
    unlocked = true;
    void getPlayer()?.unlock();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
}

/** True when the user muted notifications with the bell button. */
export function isMuted(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(MUTE_KEY) === "1";
}

/** Persists the mute choice. */
export function setMuted(muted: boolean): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(MUTE_KEY, muted ? "1" : "0");
}

export type NotifyKind = "done" | "attention" | "error";

const CUE_MAP: Record<NotifyKind, CueName> = {
  done: "success",
  attention: "notification",
  error: "error",
};

const TITLES: Record<NotifyKind, string> = {
  done: "Turno terminado",
  attention: "Necesita tu aprobación",
  error: "El turno falló",
};

/** Plays the status sound via uisfx. No-op when muted or before first user gesture. */
export function beep(kind: NotifyKind): void {
  if (typeof window === "undefined" || isMuted() || !unlocked) return;
  const sfx = getPlayer();
  if (!sfx) return;
  try {
    sfx.play(CUE_MAP[kind]);
  } catch {
    // ignore audio playback errors
  }
}

/** Asks the browser for notification permission (call from a user gesture). */
export async function requestNotifyPermission(): Promise<NotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) return "denied";
  if (Notification.permission !== "default") return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return "denied";
  }
}

/** Fires the system toast for a status change — only while the tab is hidden. */
export function systemNotify(kind: NotifyKind, body: string): void {
  if (typeof window === "undefined" || isMuted()) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (typeof document !== "undefined" && document.visibilityState === "visible") return;
  try {
    const n = new Notification(TITLES[kind], {
      body: body.slice(0, 140),
      tag: `gitbot-${kind}`,
      silent: true,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // ignore notification errors
  }
}

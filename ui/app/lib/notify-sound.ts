// Notification sounds + system notifications for bot status — Web Audio, no
// asset files. The same signals that drive the favicon (status-favicon.ts)
// drive this: a rising pair when a turn finishes, an insistent triple when a
// permission waits, a low buzz on error.
//
// - Sound plays whether the tab is visible or hidden; the mute toggle
//   (bell button in the composer) is the only off switch, persisted in
//   localStorage.
// - The system notification (Windows toast) fires only while the tab is
//   hidden — watching the chat is its own notification.
//
// Autoplay policy: a browser only lets an AudioContext run after a user
// gesture. The context is created lazily on the first click/keydown of the
// session; before that, sounds are skipped silently (the toast and the
// favicon alert already cover that window).

let ctx: AudioContext | null = null;
let unlocked = false;

const MUTE_KEY = "gitbot-notify-mute";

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

function ensureCtx(): AudioContext | null {
  if (!unlocked) return null;
  if (!ctx) {
    const AC = window.AudioContext ?? (window as any).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

// One unlock listener for the whole session, registered on first import use.
if (typeof window !== "undefined") {
  const unlock = () => {
    unlocked = true;
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
}

export type NotifyKind = "done" | "attention" | "error";

const SOUNDS: Record<NotifyKind, { freqs: number[]; ms: number; gain: number; type: OscillatorType; repeat?: number }> = {
  // done: rising pair, loud enough to hear from another window
  done: { freqs: [660, 880], ms: 140, gain: 0.5, type: "sine" },
  // attention: insistent triple, brightest — the bot is blocked on you
  attention: { freqs: [784, 784, 988], ms: 110, gain: 0.6, type: "sine", repeat: 2 },
  // error: low buzz
  error: { freqs: [220, 180], ms: 200, gain: 0.55, type: "sawtooth" },
};

const TITLES: Record<NotifyKind, string> = {
  done: "Turno terminado",
  attention: "Necesita tu aprobación",
  error: "El turno falló",
};

/** Plays the status sound. No-op when muted, when the session has no user
 *  gesture yet, or the browser has no Web Audio. */
export function beep(kind: NotifyKind): void {
  if (typeof window === "undefined" || isMuted()) return;
  const audio = ensureCtx();
  if (!audio) return;
  const spec = SOUNDS[kind];
  const rounds = spec.repeat ?? 1;
  const step = spec.ms / 1000;
  // A compressor keeps the loud gain from clipping into distortion.
  const comp = audio.createDynamicsCompressor();
  comp.connect(audio.destination);
  let t = audio.currentTime;
  for (let r = 0; r < rounds; r++) {
    for (let i = 0; i < spec.freqs.length; i++) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = spec.type;
      osc.frequency.value = spec.freqs[i];
      const at = t + i * step;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(spec.gain, at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, at + spec.ms / 1000);
      osc.connect(gain).connect(comp);
      osc.start(at);
      osc.stop(at + spec.ms / 1000 + 0.02);
    }
    t += spec.freqs.length * step + 0.08;
  }
}

/** Asks the browser for notification permission (call from a user gesture,
 *  e.g. unmuting or sending the first prompt). Returns the permission. */
export async function requestNotifyPermission(): Promise<NotificationPermission> {
  if (typeof window === "undefined" || !("Notification" in window)) return "denied";
  if (Notification.permission !== "default") return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return "denied";
  }
}

/** Fires the Windows toast for a status change — only while the tab is
 *  hidden. No-op when muted, denied, or unsupported. */
export function systemNotify(kind: NotifyKind, body: string): void {
  if (typeof window === "undefined" || isMuted()) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  if (!document.hidden) return;
  try {
    const n = new Notification(TITLES[kind], {
      body,
      // ponytail: silent=true because the beep already sounds; avoids the
      // double-alert of beep + OS sound. Revisit if beeps are ever removed.
      silent: true,
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    // Some platforms throw on constructor misuse; the beep already covered it.
  }
}

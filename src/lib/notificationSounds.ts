// Short Web Audio chimes for in-app notifications. No external audio files.
// Browsers block audio until the user interacts with the page, so callers
// must call `unlockOnFirstInteraction()` once at mount. The module also
// throttles sounds so a stack of notifications can't machine-gun the chime.
//
// There is no user-facing mute toggle: sounds always play, except while the
// user is actually on a call (the Power Dialer's ringing / connected phases).
// The Power Dialer flips `setCallActive(true)` while on a call so toasts
// still show up visually but don't make noise.

type SoundKind = "new-lead" | "new-opt-in" | "new-direct-booking" | "celebration";

const LEGACY_MUTE_KEY = "ls-notify-mute";
const MIN_INTERVAL_MS = 1000;

let ctx: AudioContext | null = null;
let unlocked = false;
let lastPlayAt = 0;
let callActive = false;

// One-time cleanup of the preference the earlier mute toggle wrote.
if (typeof localStorage !== "undefined") {
  try {
    localStorage.removeItem(LEGACY_MUTE_KEY);
  } catch {
    // ignore — storage may be unavailable in some contexts.
  }
}

export function setCallActive(active: boolean): void {
  callActive = active;
}

function getCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (ctx) return ctx;
  const Ctor =
    (window as unknown as { AudioContext?: typeof AudioContext }).AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    ctx = new Ctor();
  } catch {
    ctx = null;
  }
  return ctx;
}

/** Install a one-shot handler on the first click/keypress to satisfy browser
 *  autoplay rules. Call this once at app mount. */
export function unlockOnFirstInteraction(): void {
  if (unlocked || typeof window === "undefined") return;
  const unlock = () => {
    unlocked = true;
    const c = getCtx();
    if (c && c.state === "suspended") void c.resume();
    window.removeEventListener("pointerdown", unlock);
    window.removeEventListener("keydown", unlock);
    window.removeEventListener("touchstart", unlock);
  };
  window.addEventListener("pointerdown", unlock, { once: true });
  window.addEventListener("keydown", unlock, { once: true });
  window.addEventListener("touchstart", unlock, { once: true });
}

interface Note {
  freq: number;
  start: number;
  duration: number;
  gain?: number;
  type?: OscillatorType;
}

function playNotes(notes: Note[]): void {
  const c = getCtx();
  if (!c) return;
  if (c.state === "suspended") void c.resume();
  const now = c.currentTime;
  // Master bus with a tiny lowpass so sines read smooth, not clinical.
  const master = c.createGain();
  master.gain.value = 0.9;
  const filter = c.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 6000;
  master.connect(filter).connect(c.destination);
  for (const note of notes) {
    const osc = c.createOscillator();
    osc.type = note.type ?? "sine";
    osc.frequency.value = note.freq;
    const g = c.createGain();
    const peak = note.gain ?? 0.12;
    const startAt = now + note.start;
    const endAt = startAt + note.duration;
    g.gain.setValueAtTime(0, startAt);
    g.gain.linearRampToValueAtTime(peak, startAt + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0008, endAt);
    osc.connect(g).connect(master);
    osc.start(startAt);
    osc.stop(endAt + 0.02);
  }
}

export function play(kind: SoundKind): void {
  if (callActive) return;
  const now = Date.now();
  if (now - lastPlayAt < MIN_INTERVAL_MS) return;
  lastPlayAt = now;

  // Note durations overlap slightly so chimes feel connected, not staccato.
  switch (kind) {
    case "new-lead": {
      // Crisp two-note (perfect fifth): A4 → E5.
      playNotes([
        { freq: 440, start: 0, duration: 0.18 },
        { freq: 659.25, start: 0.1, duration: 0.3 },
      ]);
      return;
    }
    case "new-opt-in": {
      // Slightly brighter two-note (perfect fifth): C5 → G5.
      playNotes([
        { freq: 523.25, start: 0, duration: 0.18, gain: 0.11 },
        { freq: 783.99, start: 0.1, duration: 0.32, gain: 0.11 },
      ]);
      return;
    }
    case "new-direct-booking": {
      // Distinct three-note ascending C major arpeggio: C5, E5, G5.
      playNotes([
        { freq: 523.25, start: 0, duration: 0.16 },
        { freq: 659.25, start: 0.1, duration: 0.18 },
        { freq: 783.99, start: 0.22, duration: 0.42 },
      ]);
      return;
    }
    case "celebration": {
      // Four-note flourish ending on a short octave bell (C5 → G5 → C6).
      playNotes([
        { freq: 523.25, start: 0, duration: 0.14 },
        { freq: 659.25, start: 0.1, duration: 0.14 },
        { freq: 783.99, start: 0.2, duration: 0.18 },
        { freq: 1046.5, start: 0.34, duration: 0.5, gain: 0.14 },
        // Soft shimmer an octave + fifth above to sell the "flourish".
        { freq: 1567.98, start: 0.34, duration: 0.5, gain: 0.05, type: "triangle" },
      ]);
      return;
    }
  }
}

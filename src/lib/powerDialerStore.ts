/**
 * Active dialer session singleton. Raff moved dialing OFF a separate screen
 * and onto the lead page itself (Dec 2026) — a slim DialerBar renders at
 * the top of the lead page and drives the session, while the rest of the
 * page reads as any other lead view. This module keeps the live session in
 * memory and exposes a subscribe API so DialerBar (and anything else) can
 * re-render when it changes.
 *
 * One session at a time (Raff only dials one list at a time). Reloading
 * the tab ends the session, same as the previous Power Dialer page.
 */

export type Phase =
  | "ringing"
  | "connected"
  | "wrap"
  | "countdown"
  | "skipped"
  | "complete"
  | "cooldown";

export interface ActiveSession {
  id: string;
  listTitle: string;
  listKey: string;
  leadIds: string[];
  index: number;
  phase: Phase;
  paused: boolean;
  pickupMarked: boolean;
  dials: number;
  pickups: number;
  sets: number;
  skipReason: string | null;
  autoSmsNotice: string | null;
  countdownSec: number;
  startedAt: string;
  /** Lead IDs where the user explicitly overrode the auto-skip (e.g. DNC, out-of-hours). */
  overrides: string[];
  /** Call start time within the current ringing/connected phase (ms epoch), for the Connected timer. */
  callStartMs: number | null;
}

type Subscriber = () => void;

let active: ActiveSession | null = null;
const subscribers = new Set<Subscriber>();

function emit() {
  subscribers.forEach((s) => s());
}

export function subscribe(fn: Subscriber): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

export function getSnapshot(): ActiveSession | null {
  return active;
}

function nid(): string {
  return `pds_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function startSession(seed: {
  listTitle: string;
  listKey: string;
  leadIds: string[];
  startIndex?: number;
}): string {
  if (seed.leadIds.length === 0) return "";
  const id = nid();
  active = {
    id,
    listTitle: seed.listTitle,
    listKey: seed.listKey,
    leadIds: seed.leadIds,
    index: Math.max(0, Math.min(seed.leadIds.length - 1, seed.startIndex ?? 0)),
    phase: "ringing",
    paused: false,
    pickupMarked: false,
    dials: 0,
    pickups: 0,
    sets: 0,
    skipReason: null,
    autoSmsNotice: null,
    countdownSec: 3,
    startedAt: new Date().toISOString(),
    overrides: [],
    callStartMs: Date.now(),
  };
  emit();
  return id;
}

export function endSession(): void {
  active = null;
  emit();
}

function patch(p: Partial<ActiveSession>) {
  if (!active) return;
  active = { ...active, ...p };
  emit();
}

export function setIndex(idx: number) {
  if (!active) return;
  const next = Math.max(0, Math.min(active.leadIds.length - 1, idx));
  patch({
    index: next,
    phase: "ringing",
    paused: active.paused,
    pickupMarked: false,
    skipReason: null,
    autoSmsNotice: null,
    callStartMs: Date.now(),
  });
}

/** Move forward one lead or mark the session complete. */
export function advance() {
  if (!active) return;
  const next = active.index + 1;
  if (next >= active.leadIds.length) {
    patch({ phase: "complete" });
    return;
  }
  setIndex(next);
}

export function back() {
  if (!active) return;
  setIndex(Math.max(0, active.index - 1));
}

export function setPhase(phase: Phase, extra?: Partial<ActiveSession>) {
  if (!active) return;
  patch({ phase, ...(extra ?? {}) });
}

export function setPaused(paused: boolean) {
  patch({ paused });
}

export function setSkipReason(reason: string | null) {
  patch({ skipReason: reason });
}

export function setAutoSmsNotice(notice: string | null) {
  patch({ autoSmsNotice: notice });
}

export function setCountdownSec(sec: number) {
  patch({ countdownSec: sec });
}

export function addOverride(leadId: string) {
  if (!active) return;
  if (active.overrides.includes(leadId)) return;
  patch({ overrides: [...active.overrides, leadId], phase: "ringing", callStartMs: Date.now() });
}

export function markPickupLocal() {
  if (!active) return;
  patch({ pickupMarked: true, phase: "wrap", pickups: active.pickups + 1 });
}

export function markDialLocal(opts: { isSet?: boolean } = {}) {
  if (!active) return;
  patch({
    dials: active.dials + 1,
    sets: active.sets + (opts.isSet ? 1 : 0),
  });
}

/**
 * Called when the setter picks a Pre-Call Disposition (or clicks Next Lead)
 * after a Picked Up call. Moves the session into the 3-second countdown so
 * the next lead comes up automatically. `isSet` bumps the session's `sets`
 * counter when the disposition is one of the three Pre-Call booking tags
 * (Direct Booking / Outbound Booked). Pickup counters are handled when
 * Pickup itself is clicked (see `markPickupLocal`).
 */
export function completeWrap(opts: { isSet?: boolean } = {}) {
  if (!active) return;
  patch({
    sets: active.sets + (opts.isSet ? 1 : 0),
    phase: "countdown",
    countdownSec: 3,
  });
}

/** Does the given lead belong to the active session? */
export function isInSession(leadId: string): boolean {
  return Boolean(active && active.leadIds.includes(leadId));
}

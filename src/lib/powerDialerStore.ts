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

import type { CallMode } from "../types";

export type Phase =
  | "ringing"
  | "connected"
  | "wrap"
  | "countdown"
  | "skipped"
  | "complete"
  | "cooldown";

/**
 * The real call on the session's current lead (GoFunnel click-to-call).
 * The dialer frame owns the call; these fields only mirror what the frame says.
 */
export type CallStatus =
  | "placing" // asking our server to place the call
  | "opening" // the dialer frame is loading the call (embed URL)
  | "dialing" // the dialer is placing it (202, or the frame said call_started)
  | "ringing"
  | "connected"
  | "on_hold"
  | "ended" // the frame said call_ended (or the frame closed mid-call)
  | "failed" // the frame said call_failed: it could not be placed
  | "refused" // the dialer said this number may not be called: skip it
  | "error"; // anything else: shown, session paused

/** What the setter marked with the CRM's own buttons: logged when the call ends. */
export type CallMark = "answered" | "attempted" | "voicemail";

export interface LiveCall {
  id: string;
  leadId: string;
  status: CallStatus;
  requestId: string | null;
  /** The dialer rang in a window this page doesn't hold (another tab): we can't follow it. */
  untracked: boolean;
  /** Test mode on the server: every check runs, no phone rings. */
  test: boolean;
  startedAtMs: number | null;
  connectedAtMs: number | null;
  endedAtMs: number | null;
  mark: CallMark | null;
  /** Written to the CRM (logDial) — exactly once per call. */
  logged: boolean;
  /** The outcome the agent saved in the dialer (outcome_saved). */
  outcome: string | null;
  failReason: string | null;
  error: { code: string; message: string; about?: string } | null;
}

const LIVE: ReadonlySet<CallStatus> = new Set(["placing", "opening", "dialing", "ringing", "connected", "on_hold"]);

/**
 * A call is live from the request until the frame says it ended (or failed).
 * One ringing in another tab (untracked) is live until the setter marks it:
 * that's the only "it's over" we get for it.
 */
export function isCallLive(call: LiveCall | null | undefined): boolean {
  if (!call) return false;
  if (call.untracked) return !call.mark;
  return LIVE.has(call.status);
}

/** Is a real call live right now? New sessions wait until it ends. */
export function hasLiveCall(): boolean {
  return isCallLive(active?.call);
}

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
  /** How the CRM logs this session's calls (Triage for notification "Call Now"). */
  mode: CallMode;
  /** The real call on the current lead; null until it's placed. */
  call: LiveCall | null;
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

/** Starts a dial session. Returns "" (and changes nothing) while a real call is live. */
export function startSession(seed: {
  listTitle: string;
  listKey: string;
  leadIds: string[];
  startIndex?: number;
  mode?: CallMode;
}): string {
  if (seed.leadIds.length === 0) return "";
  if (hasLiveCall()) return "";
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
    mode: seed.mode ?? "outbound",
    call: null,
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
    call: null,
  });
}

/** Move forward one lead or mark the session complete. Never while a real call is live. */
export function advance() {
  if (!active || isCallLive(active.call)) return;
  const next = active.index + 1;
  if (next >= active.leadIds.length) {
    patch({ phase: "complete" });
    return;
  }
  setIndex(next);
}

export function back() {
  if (!active || isCallLive(active.call)) return;
  setIndex(Math.max(0, active.index - 1));
}

export function setPhase(phase: Phase, extra?: Partial<ActiveSession>) {
  if (!active) return;
  patch({ phase, ...(extra ?? {}) });
}

export function setPaused(paused: boolean) {
  if (!active) return;
  // Resuming after a dialer error tries the call again.
  const retry = !paused && active.call?.status === "error";
  patch(retry ? { paused, call: null } : { paused });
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
  patch({ overrides: [...active.overrides, leadId], phase: "ringing", callStartMs: Date.now(), call: null });
}

/** Sets the current lead's call (placing a new one). */
export function setCall(call: LiveCall | null) {
  patch({ call });
}

/** Updates the current call, only if it is still call `id`. */
export function patchCall(id: string, p: Partial<LiveCall>) {
  if (!active?.call || active.call.id !== id) return;
  patch({ call: { ...active.call, ...p } });
}

/** Clears the current lead's call so it is placed again (Try again). */
export function retryCall() {
  patch({ call: null, paused: false });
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

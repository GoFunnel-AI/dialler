/**
 * Click-to-call: the CRM's side of a real call placed through the GoFunnel
 * dialer frame on the lead page.
 *
 * - `placeCall` asks our server (`/api/dialer/call`) to call the session's
 *   current lead. GoFunnel answers "dialing" (the frame is already open: it
 *   rings there), "open_dialer" (load `embedUrl` in the frame) or a 409
 *   (`about: "number"` → skip the lead, `about: "agent"` → pause, never skip).
 * - `onDialerMessage` mirrors what the frame says (ringing, connected,
 *   call_ended, …) onto the session's `call`. Nothing here pretends: no timers
 *   move a call along, only the frame does.
 * - The frame itself lives in a tiny store of its own, so a session started
 *   from the lead page while one is open reuses it: a second call while it is
 *   open rings in the same frame.
 *
 * The CRM logs the call (logDial) once the call has ended and the setter has
 * marked Pickup / No Pickup — see `ClickToCallPanel`.
 */

import { useSyncExternalStore } from "react";
import { serverApi, ServerApiError } from "./serverApi";
import {
  advance,
  getSnapshot,
  isCallLive,
  markPickupLocal,
  patchCall,
  setCall,
  setPaused,
  setPhase,
  setSkipReason,
  type CallMark,
  type LiveCall,
} from "./powerDialerStore";
import { closeShiftForCall } from "./shiftStore";
import type { DialerMessage } from "../components/DialerFrame";

/** How long a lead the dialer won't call stays on screen before the next one
 *  (a little longer than the CRM's own 1.5 s skip, so the reason can be read). */
const DIALER_SKIP_MS = 2500;

// ---------------------------------------------------------------------------
// The dialer frame

export interface DialerFrameState {
  /** What the frame loads; null = no frame on the page. */
  embedUrl: string | null;
  /** From signed_in / signed_out; null = the frame hasn't said. */
  signedIn: boolean | null;
  /** The frame has sent at least one message since it loaded (safe to show). */
  heard: boolean;
}

const NO_FRAME: DialerFrameState = { embedUrl: null, signedIn: null, heard: false };
let frame: DialerFrameState = NO_FRAME;
const frameSubscribers = new Set<() => void>();

function setFrame(next: DialerFrameState) {
  frame = next;
  frameSubscribers.forEach((fn) => fn());
}

function subscribeFrame(fn: () => void): () => void {
  frameSubscribers.add(fn);
  return () => {
    frameSubscribers.delete(fn);
  };
}

export function useDialerFrame(): DialerFrameState {
  return useSyncExternalStore(subscribeFrame, () => frame, () => frame);
}

/**
 * Removes the frame (the session ended, or the lead page closed). A call
 * still live in it is over: GoFunnel frees the line.
 */
export function closeDialerFrame() {
  if (frame !== NO_FRAME) setFrame(NO_FRAME);
  const call = getSnapshot()?.call;
  if (call && isCallLive(call)) patchCall(call.id, { status: "ended", endedAtMs: Date.now() });
}

// ---------------------------------------------------------------------------
// Placing a call

export interface CallTarget {
  leadId: string;
  phone: string;
  /** The lead's full name ("Dana Ortiz"). */
  name: string;
  email?: string;
}

interface CallAnswer {
  status: "dialing" | "open_dialer";
  embedUrl: string | null;
  openUrl: string | null;
  requestId: string | null;
  test: boolean;
}

function newCall(leadId: string): LiveCall {
  return {
    id: `call_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
    leadId,
    status: "placing",
    requestId: null,
    untracked: false,
    test: false,
    startedAtMs: null,
    connectedAtMs: null,
    endedAtMs: null,
    mark: null,
    logged: false,
    outcome: null,
    failReason: null,
    error: null,
  };
}

function current(id: string): LiveCall | null {
  const call = getSnapshot()?.call;
  return call && call.id === id ? call : null;
}

/** Errors after which GoFunnel may have placed the call anyway (the answer was lost). */
const UNSURE_CODES = new Set(["network", "dialer_timeout", "dialer_unreachable"]);

/** The request failed in a way that doesn't say whether the call went out. */
export function mayHaveBeenPlaced(call: LiveCall | null | undefined): boolean {
  return !!call && call.status === "error" && !!call.error && UNSURE_CODES.has(call.error.code);
}

/**
 * One idempotency key per call attempt. After an error that doesn't say
 * whether the call went out, the next try on the same lead reuses it, so
 * GoFunnel places that call at most once (it replays its first answer).
 */
let retryKey: { leadId: string; key: string; atMs: number } | null = null;
const RETRY_KEY_MS = 10 * 60_000;

function attemptKey(leadId: string): { key: string; atMs: number } {
  const reuse = retryKey && retryKey.leadId === leadId && Date.now() - retryKey.atMs < RETRY_KEY_MS ? retryKey : null;
  retryKey = null;
  return reuse ?? { key: crypto.randomUUID(), atMs: Date.now() };
}

/**
 * Calls the session's current lead. Does nothing if that lead already has a
 * call. An open auto-dial shift is closed first (same dialer agent); if it is
 * on a call of its own, nothing is placed and the session pauses.
 */
export async function placeCall(target: CallTarget): Promise<void> {
  const session = getSnapshot();
  if (!session || session.call) return;
  const call = newCall(target.leadId);
  setCall(call);
  const free = await closeShiftForCall();
  // Ended, or left the lead page, while the shift was closing: no call.
  if (current(call.id)?.status !== "placing") return;
  if (!free) {
    setCall(null);
    setPaused(true);
    return;
  }
  const attempt = attemptKey(target.leadId);

  const [firstName, ...rest] = target.name.trim().split(/\s+/);
  let answer: CallAnswer;
  try {
    answer = await serverApi<CallAnswer>("/api/dialer/call", {
      body: {
        phone: target.phone,
        firstName: firstName || undefined,
        lastName: rest.join(" ") || undefined,
        email: target.email || undefined,
        leadId: target.leadId,
        idempotencyKey: attempt.key,
      },
    });
  } catch (err) {
    if (!current(call.id)) return;
    const e = err instanceof ServerApiError
      ? err
      : new ServerApiError(0, "error", "Something went wrong placing the call. Try again.");
    if (e.about === "number") {
      skipLead(e.message, call.id);
      return;
    }
    if (UNSURE_CODES.has(e.code)) retryKey = { leadId: target.leadId, ...attempt };
    // "agent" answers (busy, not on the roster, no licence) and setup problems:
    // every lead would get the same answer, so pause instead of skipping.
    patchCall(call.id, { status: "error", error: { code: e.code, message: e.message, about: e.about } });
    setPaused(true);
    return;
  }

  const now = current(call.id);
  if (!now) return;
  const base = { requestId: answer.requestId, test: !!answer.test };
  if (answer.status === "dialing") {
    // The agent's dialer is already open and the call rings there: in our
    // frame when we hold one, otherwise in another tab we can't follow.
    patchCall(call.id, {
      ...base,
      untracked: !frame.embedUrl,
      ...(now.status === "placing" ? { status: "dialing" as const } : {}),
    });
    return;
  }
  if (!answer.embedUrl) {
    patchCall(call.id, {
      ...base,
      status: "error",
      error: {
        code: "site_not_listed",
        message: "This website isn't on the dialer's allowed list yet. A dialer admin adds it under Settings → Developers → Websites.",
      },
    });
    setPaused(true);
    return;
  }
  setFrame({ embedUrl: answer.embedUrl, signedIn: frame.signedIn, heard: false });
  patchCall(call.id, { ...base, ...(now.status === "placing" ? { status: "opening" as const } : {}) });
}

/**
 * Skips the session's current lead because it can't be called (no phone, or
 * the dialer refused the number), then moves on unless the session is paused.
 */
export function skipLead(reason: string, callId?: string) {
  const session = getSnapshot();
  if (!session) return;
  const refused = { status: "refused" as const, error: { code: "refused", message: reason, about: "number" } };
  let id = callId;
  if (!id) {
    const call = { ...newCall(session.leadIds[session.index] ?? ""), ...refused };
    setCall(call);
    id = call.id;
  } else {
    patchCall(id, refused);
  }
  setPhase("skipped");
  setSkipReason(reason);
  if (session.paused) return;
  window.setTimeout(() => {
    const later = getSnapshot();
    if (later && later.call?.id === id && later.phase === "skipped") advance();
  }, DIALER_SKIP_MS);
}

// ---------------------------------------------------------------------------
// What the setter marks, and what the frame says

/** Can the setter mark Pickup / No Pickup on this call now? */
export function canMark(call: LiveCall | null | undefined): boolean {
  if (!call || call.mark || call.logged) return false;
  if (call.untracked) return true;
  return call.status === "dialing" || call.status === "ringing" || call.status === "connected"
    || call.status === "on_hold" || call.status === "ended";
}

/** The setter's Pickup / No Pickup / Voicemail Drop. Logged when the call ends. */
export function markCall(mark: CallMark) {
  const call = getSnapshot()?.call;
  if (!call || !canMark(call)) return;
  patchCall(call.id, { mark });
  // Pickup opens the Pre-Call Dispositions right away, as before.
  if (mark === "answered") markPickupLocal();
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** Everything the dialer frame says. */
export function onDialerMessage(message: DialerMessage) {
  if (message.type === "signed_in" || message.type === "signed_out") {
    setFrame({ ...frame, signedIn: message.type === "signed_in", heard: true });
  } else if (!frame.heard) {
    setFrame({ ...frame, heard: true });
  }

  const call = getSnapshot()?.call;
  if (!call || call.untracked) return;
  // Messages about another click-to-call request are not about this call.
  const requestId = str(message.request_id);
  if (requestId && call.requestId && requestId !== call.requestId) return;

  const live = isCallLive(call);
  const now = Date.now();
  switch (message.type) {
    case "call_started":
      if (live) {
        patchCall(call.id, {
          startedAtMs: call.startedAtMs ?? now,
          ...(call.status === "placing" || call.status === "opening" ? { status: "dialing" as const } : {}),
        });
      }
      break;
    case "ringing":
      if (live) patchCall(call.id, { status: "ringing", startedAtMs: call.startedAtMs ?? now });
      break;
    case "connected":
      if (live) {
        patchCall(call.id, {
          status: "connected",
          startedAtMs: call.startedAtMs ?? now,
          connectedAtMs: call.connectedAtMs ?? now,
        });
      }
      break;
    case "on_hold":
      if (live) patchCall(call.id, { status: "on_hold" });
      break;
    case "off_hold":
      if (call.status === "on_hold") patchCall(call.id, { status: "connected" });
      break;
    case "call_failed":
      if (live) {
        patchCall(call.id, {
          status: "failed",
          failReason: str(message.reason) ?? "The dialer couldn't place the call.",
        });
      }
      break;
    case "outcome_saved":
      patchCall(call.id, { outcome: str(message.outcome) });
      break;
    case "call_ended":
      if (live) patchCall(call.id, { status: "ended", endedAtMs: now });
      break;
  }
}

/** Seconds on the line, connected → ended (0 when the dialer never said connected). */
export function callDurationSec(call: LiveCall): number {
  if (!call.connectedAtMs || !call.endedAtMs) return 0;
  return Math.max(0, Math.round((call.endedAtMs - call.connectedAtMs) / 1000));
}

/** Short state for the bar's chip. */
export function callLabel(call: LiveCall, frameState: DialerFrameState): string {
  switch (call.status) {
    case "placing":
    case "opening":
      return frameState.signedIn === false ? "Dialer sign-in needed" : "Connecting dialer…";
    case "dialing":
      return call.untracked ? "Calling in your open dialer" : "Calling…";
    case "ringing":
      return "Ringing";
    case "connected":
      return "Connected";
    case "on_hold":
      return "On hold";
    case "ended":
      return "Call ended";
    case "failed":
      return "Call failed";
    case "refused":
      return "Can't call this number";
    case "error":
      if (call.error?.code === "dialer_not_configured") return "Dialer not connected yet";
      if (call.error?.code === "site_not_listed") return "Website not on the dialer's list";
      if (call.error?.about === "agent") return "Dialer can't call for you now";
      return "Dialer problem";
  }
}

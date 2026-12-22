/**
 * What the CRM knows about a running auto-dial shift, built
 * only from what the GoFunnel dialer frame tells it (GoFunnel dialer API
 * guide, "Auto-dial in your app" → "What the frame tells your page"):
 *
 *  - `shift_status { status }`: connecting | paused | ready | on_call | wrap_up | problem
 *  - `call_started { phone, name }`, then `call_lead { phone, name, email, lead_id, crm_contact_id }`
 *  - `outcome_saved { outcome, outcome_label, next }`, then `call_ended`
 *  - `shift_ended { reason }`, `signed_in`, `signed_out`
 *
 * Pure (the time is passed in), so the test reads it.
 */

export type ShiftStatus = "connecting" | "paused" | "ready" | "on_call" | "wrap_up" | "problem";

const STATUSES: readonly ShiftStatus[] = ["connecting", "paused", "ready", "on_call", "wrap_up", "problem"];

export interface ShiftCall {
  /** As the dialer sent it (`+1` and ten digits for a US number). */
  phone: string;
  name: string | null;
  email: string | null;
  /** GoFunnel's lead id, once the dialer has read who they are. */
  leadId: string | null;
  crmContactId: string | null;
  startedAt: number;
}

export interface ShiftLogEntry {
  /** Unique within the shift. */
  key: string;
  name: string | null;
  phone: string | null;
  outcome: string;
  outcomeLabel: string;
  at: number;
}

export interface ShiftState {
  /** null until the frame says its first status. */
  status: ShiftStatus | null;
  /** The frame asked the agent to sign in to the dialer. */
  signedOut: boolean;
  /** The person on the line now. */
  call: ShiftCall | null;
  /** The call before (an outcome can be saved after the line empties). */
  lastCall: ShiftCall | null;
  /** People put through this shift (one per `call_started`). */
  calls: number;
  /** Saved outcomes, newest first. */
  log: ShiftLogEntry[];
  /** Set once the frame said `shift_ended`. */
  ended: { reason: string | null } | null;
}

export const SHIFT_START: ShiftState = {
  status: null,
  signedOut: false,
  call: null,
  lastCall: null,
  calls: 0,
  log: [],
  ended: null,
};

export interface FrameMessage {
  type: string;
  [key: string]: unknown;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

/** The next state after one frame message. Unknown messages change nothing. */
export function shiftReducer(state: ShiftState, message: FrameMessage, now: number): ShiftState {
  if (state.ended) return state;
  switch (message.type) {
    case "shift_status": {
      const status = message.status as ShiftStatus;
      return STATUSES.includes(status) ? { ...state, status } : state;
    }
    case "signed_out":
      return { ...state, signedOut: true };
    case "signed_in":
      return { ...state, signedOut: false };
    case "call_started": {
      const phone = text(message.phone) ?? "";
      if (state.call && state.call.phone === phone) return state;
      return {
        ...state,
        signedOut: false,
        lastCall: state.call ?? state.lastCall,
        call: { phone, name: text(message.name), email: null, leadId: null, crmContactId: null, startedAt: now },
        calls: state.calls + 1,
      };
    }
    case "call_lead": {
      const phone = text(message.phone) ?? state.call?.phone ?? "";
      // Who the last call was, read after it ended: fill that in, it is not a new call.
      if (!state.call && state.lastCall && state.lastCall.phone === phone) {
        const last = state.lastCall;
        return {
          ...state,
          lastCall: {
            ...last,
            name: text(message.name) ?? last.name,
            email: text(message.email),
            leadId: text(message.lead_id),
            crmContactId: text(message.crm_contact_id),
          },
        };
      }
      const known = state.call && state.call.phone === phone ? state.call : null;
      const call: ShiftCall = {
        phone,
        name: text(message.name) ?? known?.name ?? null,
        email: text(message.email),
        leadId: text(message.lead_id),
        crmContactId: text(message.crm_contact_id),
        startedAt: known?.startedAt ?? now,
      };
      // A lead for a call we never heard start still counts as one call.
      return { ...state, call, calls: known ? state.calls : state.calls + 1 };
    }
    case "outcome_saved": {
      const who = state.call ?? state.lastCall;
      const outcome = text(message.outcome) ?? "";
      const entry: ShiftLogEntry = {
        key: `${now}-${state.log.length}`,
        name: who?.name ?? null,
        phone: who?.phone || null,
        outcome,
        outcomeLabel: text(message.outcome_label) ?? (outcome || "Saved"),
        at: now,
      };
      return { ...state, log: [entry, ...state.log] };
    }
    case "call_ended":
      return state.call ? { ...state, lastCall: state.call, call: null } : state;
    case "shift_ended":
      return { ...state, call: null, ended: { reason: text(message.reason) } };
    default:
      return state;
  }
}

/** Why the shift ended, when it was not simply ended (`reason: "ended"`); else null. */
export function shiftEndReason(reason: string | null): string | null {
  return reason && reason !== "ended" ? reason : null;
}

export type ShiftCommand = "pause" | "resume";

/** On the line, or its outcome not saved yet: a pause waits for the save. */
export function isShiftInCall(status: ShiftStatus | null): boolean {
  return status === "on_call" || status === "wrap_up";
}

/** Is a Pause / Resume still unanswered after the frame said `status`? A pause asked for during a call is, until the save. */
export function pendingAfterStatus(pending: ShiftCommand | null, status: ShiftStatus | null): ShiftCommand | null {
  return pending === "pause" && isShiftInCall(status) ? pending : null;
}

/**
 * Must leaving the Power Dialer page send a pause? Yes when calls may still
 * come: ready, during a call (the pause waits for its save), or a Resume that
 * was just pressed. Not when a pause is already on its way, nor when already
 * paused, so a pause reason picked in the dialer stays.
 */
export function leavingNeedsPause(status: ShiftStatus | null, pending: ShiftCommand | null): boolean {
  if (pending === "pause") return false;
  return status === "ready" || isShiftInCall(status) || pending === "resume";
}

/** The shift in a few words, for the bar on the other pages. */
export function shiftBarLabel(shift: ShiftState): string {
  if (shift.signedOut) return "Sign in to the dialer";
  switch (shift.status) {
    case null:
      return "Opening…";
    case "connecting":
      return "Connecting";
    case "paused":
      return "Paused";
    case "ready":
      return "Pausing…";
    case "on_call":
      return `On a call with ${shift.call?.name ?? "a lead"}`;
    case "wrap_up":
      return "Wrap-up";
    case "problem":
      return "Not dialing";
  }
}

/** The last used campaign first; the rest keep the dialer's order. */
export function lastUsedFirst<T extends { id: string }>(campaigns: T[], lastId: string | null): T[] {
  const last = campaigns.find((c) => c.id === lastId);
  return last ? [last, ...campaigns.filter((c) => c !== last)] : campaigns;
}

/**
 * The running auto-dial shift, kept above the pages so it survives moving
 * around the CRM. One shift at a time.
 *
 * - `ShiftHost` (in the Shell) mounts the dialer frame once and keeps it in the
 *   same place in the page: a frame that is removed or moved ends the shift.
 * - The Power Dialer page opens a shift (`openShift`); the bar on the other
 *   pages, the click-to-call buttons and Sign out read it from here.
 * - Click-to-call uses the same dialer agent. While a shift is open GoFunnel
 *   either refuses the call (agent on a call) or takes the agent off Ready and
 *   rings it inside the shift's frame, where the CRM can't follow it. So
 *   calling a lead closes the shift by itself first (`closeShiftForCall`).
 *   Only while someone is on the line (or their outcome isn't saved) does
 *   `blockedByShift` ask the person to finish that first.
 */

import { useSyncExternalStore } from "react";
import { setPaused } from "./powerDialerStore";
import type { ShiftCampaign, ShiftLink } from "./shiftApi";
import {
  SHIFT_START,
  isShiftInCall,
  leavingNeedsPause,
  pendingAfterStatus,
  shiftEndReason,
  shiftReducer,
  type FrameMessage,
  type ShiftCommand,
  type ShiftState,
} from "./shiftState";

export interface ShiftSummary {
  campaignName: string;
  calls: number;
  outcomes: number;
  /** Why it ended, when the agent didn't simply end it; else null. */
  reason: string | null;
}

export interface RunningShift {
  link: ShiftLink;
  campaign: ShiftCampaign;
  startedAt: number;
  /** What the frame has said so far. */
  shift: ShiftState;
  /** A Pause / Resume the frame hasn't answered yet. */
  pending: ShiftCommand | null;
  /** End shift was pressed. */
  ending: boolean;
}

/** What the person tried to do that needs the shift ended first. */
export type EndFirstReason = "call" | "sign-out";

export interface ShiftSnapshot {
  running: RunningShift | null;
  lastShift: ShiftSummary | null;
  /** The "End your shift first" box is open, and why. */
  endFirst: EndFirstReason | null;
}

const NONE: ShiftSnapshot = { running: null, lastShift: null, endFirst: null };
let snapshot: ShiftSnapshot = NONE;
/** Sends a message to the dialer frame, while one is mounted. */
let postToFrame: ((type: string) => void) | null = null;
/** The Shell is on screen, so a shift opened now has somewhere to run. */
let hosted = false;
const subscribers = new Set<() => void>();

function set(next: ShiftSnapshot) {
  snapshot = next;
  subscribers.forEach((fn) => fn());
}

function patchRunning(p: Partial<RunningShift>) {
  if (snapshot.running) set({ ...snapshot, running: { ...snapshot.running, ...p } });
}

function subscribe(fn: () => void): () => void {
  subscribers.add(fn);
  return () => {
    subscribers.delete(fn);
  };
}

export function getShift(): ShiftSnapshot {
  return snapshot;
}

export function useShift(): ShiftSnapshot {
  return useSyncExternalStore(subscribe, getShift, getShift);
}

/** The Shell is mounted. Its cleanup (signed out) forgets the shift: the frame is gone. */
export function hostShifts(): () => void {
  hosted = true;
  return () => {
    hosted = false;
    set(NONE);
  };
}

/** The mounted frame's way in. Returns the cleanup. */
export function attachShiftFrame(post: (type: string) => void): () => void {
  postToFrame = post;
  return () => {
    if (postToFrame === post) postToFrame = null;
  };
}

/** Opens a shift on its fresh link. Nothing if one is already running, or the person signed out meanwhile. */
export function openShift(link: ShiftLink, campaign: ShiftCampaign): void {
  if (!hosted || snapshot.running) return;
  // A list being dialed from the lead page waits: the same agent can't do both.
  setPaused(true);
  rememberCampaign(campaign.id);
  set({
    running: { link, campaign, startedAt: Date.now(), shift: SHIFT_START, pending: null, ending: false },
    lastShift: null,
    endFirst: null,
  });
}

/** Everything the shift's frame says. */
export function onShiftMessage(message: FrameMessage): void {
  const running = snapshot.running;
  if (!running) return;
  const shift = shiftReducer(running.shift, message, Date.now());
  if (shift.ended) {
    closeShift(shift.ended.reason);
    return;
  }
  const pending = message.type === "shift_status" ? pendingAfterStatus(running.pending, shift.status) : running.pending;
  if (shift !== running.shift || pending !== running.pending) patchRunning({ shift, pending });
}

export function sendShiftCommand(command: ShiftCommand): void {
  if (!snapshot.running || snapshot.running.ending) return;
  postToFrame?.(command);
  patchRunning({ pending: command });
}

/** The frame didn't answer a Pause / Resume: stop showing it as pending. */
export function clearPendingCommand(): void {
  if (snapshot.running?.pending) patchRunning({ pending: null });
}

/** The person went to another page: no new call may reach them there. A live call goes on. */
export function pauseForLeaving(): void {
  const running = snapshot.running;
  if (running && leavingNeedsPause(running.shift.status, running.pending)) sendShiftCommand("pause");
}

/** Asks the frame to end the shift; it answers `shift_ended`. */
export function endShift(): void {
  if (!snapshot.running || snapshot.running.ending) return;
  patchRunning({ ending: true, pending: null });
  postToFrame?.("end_shift");
}

/** The shift is over: takes the frame down and keeps the summary. */
export function closeShift(reason: string | null): void {
  const running = snapshot.running;
  if (!running) return;
  set({
    running: null,
    lastShift: {
      campaignName: running.campaign.name,
      calls: running.shift.calls,
      outcomes: running.shift.log.length,
      reason: shiftEndReason(reason),
    },
    endFirst: null,
  });
}

/**
 * Does the running shift stand in the way? Then the "End your shift first" box
 * opens. Signing out: always. Calling a lead: only during a call of the
 * shift's own, else `closeShiftForCall` ends the shift when the call is placed.
 */
export function blockedByShift(reason: EndFirstReason): boolean {
  const running = snapshot.running;
  if (!running) return false;
  if (reason === "call" && !isShiftInCall(running.shift.status)) return false;
  set({ ...snapshot, endFirst: reason });
  return true;
}

/** Resolves once `done` is true, or after `maxMs`. */
function until(done: () => boolean, maxMs: number): Promise<void> {
  return new Promise((resolve) => {
    if (done()) {
      resolve();
      return;
    }
    const finish = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(finish, maxMs);
    const unsubscribe = subscribe(() => {
      if (done()) finish();
    });
  });
}

/** Longest wait for the dialer to say it is paused, then for the shift to be over (the console gives up on it after 8 s). */
const PAUSE_WAIT_MS = 6_000;
const END_WAIT_MS = 12_000;

/**
 * Frees the agent for a click-to-call: pauses first, so nobody who is just
 * answering is dropped, then ends the shift. False when someone got through
 * meanwhile (the box opens: that call comes first) or it didn't end in time.
 */
export async function closeShiftForCall(): Promise<boolean> {
  if (!snapshot.running) return true;
  pauseForLeaving();
  await until(() => {
    const r = snapshot.running;
    return !r || r.ending || isShiftInCall(r.shift.status) || (r.pending === null && r.shift.status !== "ready");
  }, PAUSE_WAIT_MS);
  if (blockedByShift("call")) return false;
  endShift();
  await until(() => !snapshot.running, END_WAIT_MS);
  return !snapshot.running;
}

export function dismissEndFirst(): void {
  if (snapshot.endFirst) set({ ...snapshot, endFirst: null });
}

// ---------------------------------------------------------------------------
// The campaign this browser last opened a shift on

const LAST_CAMPAIGN_KEY = "ls-last-shift-campaign";

function rememberCampaign(id: string) {
  try {
    localStorage.setItem(LAST_CAMPAIGN_KEY, id);
  } catch {
    // storage blocked: the list just isn't reordered next time
  }
}

export function lastCampaignId(): string | null {
  try {
    return localStorage.getItem(LAST_CAMPAIGN_KEY);
  } catch {
    return null;
  }
}

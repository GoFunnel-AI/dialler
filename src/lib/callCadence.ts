/**
 * Call cadence rules Raff walked through on 17 Dec:
 *
 *   • A fresh lead gets ONE dial. If no pickup, the auto SMS fires and the
 *     setter waits.
 *   • The SECOND dial can only happen 30 minutes after the first — no
 *     back-to-back triple-ringing.
 *   • Max 3 dials per lead per calendar day.
 *
 * `evaluate` tells callers (DialerBar's auto-skip logic, the lead-page Dial
 * button) whether a dial is allowed right now, and gives a short reason.
 */

import type { Activity } from "../types";

export const SECOND_DIAL_GAP_MIN = 30;
export const DAILY_DIAL_CAP = 3;

export interface CadenceState {
  allowed: boolean;
  reason?: string;
  /** Minutes you still need to wait before the next dial is allowed. */
  waitMin?: number;
  /** Number of outbound dials already made today. */
  todayCount: number;
}

export function callCadence(leadId: string, activities: Activity[], now = new Date()): CadenceState {
  const todayStart = startOfLocalDay(now);
  const todayDials = activities.filter(
    (a) =>
      a.leadId === leadId &&
      a.kind === "call" &&
      a.direction === "outbound" &&
      new Date(a.at) >= todayStart,
  );

  if (todayDials.length >= DAILY_DIAL_CAP) {
    return {
      allowed: false,
      reason: `Daily cap reached · ${DAILY_DIAL_CAP} dials today`,
      todayCount: todayDials.length,
    };
  }

  // Second-dial lock: once there is at least one outbound dial today, the
  // next one has to be 30 min after the most recent dial.
  if (todayDials.length >= 1) {
    const mostRecent = todayDials
      .map((a) => +new Date(a.at))
      .reduce((max, t) => (t > max ? t : max), 0);
    const gapMs = now.getTime() - mostRecent;
    const need = SECOND_DIAL_GAP_MIN * 60_000;
    if (gapMs < need) {
      const waitMin = Math.ceil((need - gapMs) / 60_000);
      return {
        allowed: false,
        reason: `Second dial in ${waitMin} min · 30-min gap`,
        waitMin,
        todayCount: todayDials.length,
      };
    }
  }

  return { allowed: true, todayCount: todayDials.length };
}

function startOfLocalDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

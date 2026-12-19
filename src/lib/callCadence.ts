/**
 * Call cadence rules.
 *
 * Dec 2026 (Raff): the 30-minute second-dial gap was lifted — someone else
 * is managing the second-dial cadence externally, so Dial is always
 * clickable on the lead page. The daily cap stays as a cheap safety for
 * the auto-dialer's skip rules.
 *
 *   • Max 3 dials per lead per calendar day.
 *
 * `callCadence` tells callers (DialerBar's auto-skip logic, the lead-page
 * Dial button) whether a dial is allowed right now, and gives a short
 * reason.
 */

import type { Activity } from "../types";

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

  return { allowed: true, todayCount: todayDials.length };
}

function startOfLocalDay(d: Date): Date {
  const out = new Date(d);
  out.setHours(0, 0, 0, 0);
  return out;
}

import { civilInET } from "./format.js";
import type { Opportunity, SetConfirmationStatus } from "../types";

/**
 * The rules behind the three setter views (Today's Sets, My Future Sets, Unconfirmed),
 * the Inbox's "Needs Confirming" group and the calendar's confirmed / unconfirmed edge.
 * Every "day" here is the Eastern civil day of the call (`demoAt`), never of when the
 * set was made.
 */

type SetLike = Pick<Opportunity, "status" | "demoAt" | "confirmed" | "confirmationStatus">;

/** What a confirm click saves: both fields, so whichever one a screen reads agrees. */
export function confirmationPatch(
  status: SetConfirmationStatus = "Confirmed",
): Pick<Opportunity, "confirmed" | "confirmationStatus"> {
  return { confirmed: status === "Confirmed", confirmationStatus: status };
}

/** Confirmed: `confirmationStatus` says so, or (older sets without it) `confirmed` isn't false. */
export function setIsConfirmed(opp: Pick<Opportunity, "confirmed" | "confirmationStatus">): boolean {
  if (opp.confirmationStatus) return opp.confirmationStatus === "Confirmed";
  return opp.confirmed !== false;
}

/** Days from today to the call, on the Eastern calendar (0 = today, 1 = tomorrow, -1 = yesterday). */
function callDayOffset(iso: string, now: Date): number | null {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const a = civilInET(new Date(t));
  const b = civilInET(now);
  return Math.round((Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86_400_000);
}

/** Today's Sets: still booked, and the call is today (ET). */
export function isTodaysSet(opp: SetLike, now: Date): boolean {
  return opp.status === "Demo Booked" && callDayOffset(opp.demoAt, now) === 0;
}

/** My Future Sets: still booked, and the call is on a day after today (ET). */
export function isFutureSet(opp: SetLike, now: Date): boolean {
  const days = opp.status === "Demo Booked" ? callDayOffset(opp.demoAt, now) : null;
  return days !== null && days > 0;
}

/** Unconfirmed: still booked, the call hasn't happened yet, and nobody has confirmed it. */
export function isUnconfirmedSet(opp: SetLike, now: Date): boolean {
  if (opp.status !== "Demo Booked" || setIsConfirmed(opp)) return false;
  const t = Date.parse(opp.demoAt);
  return !Number.isNaN(t) && t > now.getTime();
}

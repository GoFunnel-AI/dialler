/**
 * Post-booking lists (family `post`, group `flow`), plan §4.2. They go by the latest set once it is no longer a
 * live booking, and only while the lead is not in the flow (no chain or webinar list applies). A connect changes
 * nothing here (their cadence is keep/keep).
 */
import { RGA_DELAY_MS, SHOW_NO_CLOSE_DELAY_MS } from "../constants.js";
import type { Hit } from "./chain.js";
import type { Context } from "./context.js";

/** RGA Signed Clients: `won_at+14d ≤ now` ([@27:03]–[@27:15]). Never leaves by itself. */
export function rga(c: Context): Hit | null {
  return c.wonAt !== null && c.now >= c.wonAt + RGA_DELAY_MS ? { listId: "rga", dueExitAt: null } : null;
}

/** Show No Close 14+: latest set Demo Completed, not won, no live booking, `demo_at+14d ≤ now`. Days 0–14: no list ([@25:44]). */
export function showNoClose(c: Context): Hit | null {
  const s = c.latestSet;
  if (!s || s.status !== "Demo Completed" || c.won || c.liveBookings.length) return null;
  return c.now >= s.demoAt + SHOW_NO_CLOSE_DELAY_MS ? { listId: "snc14", dueExitAt: null } : null;
}

/** NS / CA / RS: latest set No Show, Cancelled or Rescheduled; no live booking; never won ([@25:06]). */
export function noShowCancelResched(c: Context): Hit | null {
  const s = c.latestSet;
  if (!s || c.won || c.liveBookings.length) return null;
  return s.status === "No Show" || s.status === "Cancelled" || s.status === "Rescheduled" ? { listId: "nscars", dueExitAt: null } : null;
}

/** Won → RGA (from 14 days), Demo Completed → Show No Close (from 14 days), No Show / Cancelled / Rescheduled → NS/CA/RS. */
export function postList(c: Context): Hit | null {
  if (c.won) return rga(c);
  return showNoClose(c) ?? noShowCancelResched(c);
}

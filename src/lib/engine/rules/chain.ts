/**
 * Chain lists (family `chain`, group `flow`), plan §4.2. Each rule assumes the lead is in the flow and past the
 * global exits; `chainList` checks that and picks the first match.
 */
import { CHAIN_END_MS, FIRST_WEEK_END_MS, SPEED_TO_LEAD_END_MS, URGENT_WINDOW_MS, WEBINAR_CHAIN_END_MS, WEBINAR_LIST_END_MS, WEBINAR_UNDER7_END_MS } from "../constants.js";
import type { ListId } from "../lists.js";
import type { Context } from "./context.js";

export interface Hit {
  listId: ListId;
  /** When the lead is due to leave by time alone, or null. */
  dueExitAt: number | null;
  /** Nurture only: the claimant. */
  owner?: string;
}

const within = (now: number, from: number, to: number) => from <= now && now < to;

/** Urgent: `now < A+3m` (§8a.1: an unanswered lead stays the full 3 minutes). All paths. */
export function urgent(c: Context): Hit | null {
  return c.now < c.A + URGENT_WINDOW_MS ? { listId: "urgent", dueExitAt: c.A + URGENT_WINDOW_MS } : null;
}

/** Speed To Lead: `A+3m ≤ now < A+24h`, webinar paths too (§8a.4, §8a.9). */
export function speedToLead(c: Context): Hit | null {
  return within(c.now, c.A + URGENT_WINDOW_MS, c.A + SPEED_TO_LEAD_END_MS) ? { listId: "stl", dueExitAt: c.A + SPEED_TO_LEAD_END_MS } : null;
}

/**
 * Direct Bookings (No Triage): path `direct`, untriaged, call still ahead, `now ≥ A+24h`. Leaves when triaged,
 * when the call time passes (§8a.10), when the booking changes, or on a connect.
 *
 * Webinar self-bookers (path `webinar_direct`) never come here, not even at J+7d: owner decision §8a.19
 * (option b of §8.7, per Raff at [@12:28]) — at J+7d they leave Webinar Direct and go on no list until the call's outcome.
 */
export function directBookings(c: Context): Hit | null {
  const set = c.untriagedFutureDirect;
  if (c.path !== "direct" || !set || c.now < c.A + SPEED_TO_LEAD_END_MS) return null;
  return { listId: "direct", dueExitAt: set.demoAt };
}

/** A self-booker whose booking is still live is never on Resource Opt-Ins, <7 or 7–30 (§4.2, §7 Webinar). */
const bookedAhead = (c: Context) => c.untriagedFutureDirect !== null;

/** Resource Opt-Ins: path `optin`, `A+24h ≤ now < A+8d` (§8a.7). Then 7–30 by label (§8.16 default: a paid opt-in goes to Paid 7–30). */
export function resourceOptIns(c: Context): Hit | null {
  if (c.path !== "optin" || bookedAhead(c)) return null;
  return within(c.now, c.A + SPEED_TO_LEAD_END_MS, c.A + FIRST_WEEK_END_MS) ? { listId: "optin", dueExitAt: c.A + FIRST_WEEK_END_MS } : null;
}

/** Organic <7 / Paid <7, by label. Standard path: `A+24h ≤ now < A+8d`. Webinar path: `J+7d ≤ now < J+14d`. */
export function under7(c: Context): Hit | null {
  if (bookedAhead(c)) return null;
  const listId: ListId = c.labels.paid ? "paid7" : "organic7";
  if (c.path === "standard" && within(c.now, c.A + SPEED_TO_LEAD_END_MS, c.A + FIRST_WEEK_END_MS)) return { listId, dueExitAt: c.A + FIRST_WEEK_END_MS };
  if (c.path === "webinar" && c.J !== null && within(c.now, c.J + WEBINAR_LIST_END_MS, c.J + WEBINAR_UNDER7_END_MS)) return { listId, dueExitAt: c.J + WEBINAR_UNDER7_END_MS };
  return null;
}

/** Organic 7–30 / Paid 7–30, by label (§8a.6). `A+8d ≤ now < A+30d` (standard and opt-in); webinar path `J+14d ≤ now < J+30d`. */
export function sevenTo30(c: Context): Hit | null {
  if (bookedAhead(c)) return null;
  const listId: ListId = c.labels.paid ? "paid730" : "organic730";
  if ((c.path === "standard" || c.path === "optin") && within(c.now, c.A + FIRST_WEEK_END_MS, c.A + CHAIN_END_MS)) return { listId, dueExitAt: c.A + CHAIN_END_MS };
  if (c.path === "webinar" && c.J !== null && within(c.now, c.J + WEBINAR_UNDER7_END_MS, c.J + WEBINAR_CHAIN_END_MS)) return { listId, dueExitAt: c.J + WEBINAR_CHAIN_END_MS };
  return null;
}

/** First match wins: Urgent, Speed To Lead, Direct Bookings (checked first among the 24-hour lists), Resource Opt-Ins, <7, 7–30. */
export const CHAIN_RULES = [urgent, speedToLead, directBookings, resourceOptIns, under7, sevenTo30] as const;

export function chainList(c: Context): Hit | null {
  if (!c.inFlow) return null;
  for (const rule of CHAIN_RULES) {
    const hit = rule(c);
    if (hit) return hit;
  }
  return null;
}

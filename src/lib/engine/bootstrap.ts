/**
 * Go-live (plan §4.5): every existing lead is placed by the SAME rules the engine runs live. This file only turns
 * what the backfill reads into `LeadFacts`; the placement itself is `evaluate` with no current memberships.
 *
 * - A: the latest arrival (a dated return, a self-booking or a webinar registration), else Close `date_created`.
 * - Connections: only those at or after A block the flow. They are every answered call the CRM has, plus a
 *   read-only pull of Close call activities for leads whose latest arrival is in the last 30 days.
 * - `webinar_joined_at`: the registration time, else the Webinar Date field, else `date_created`.
 * - The ~1,159 past bookings with no outcome land on no list (§8a.13): a booked set whose call time has passed is
 *   not a live booking, and it isn't an outcome either.
 */
import { arrivalsOf, isWebinarRegistration, latestArrival } from "./arrivals.js";
import { CLOSE_CALL_HISTORY_WINDOW_MS } from "./constants.js";
import { evaluate, type Evaluation } from "./evaluate.js";
import type { LeadFacts } from "./facts.js";

/** What the backfill reads for one lead, before the Close call history pull. */
export interface BootstrapInput extends Omit<LeadFacts, "webinarJoinedAt" | "connections"> {
  /** Close "Webinar Evergreen Pipeline (Amplivert)". */
  webinarPipeline: string | null;
  /** When it became Registered / VIP Registered, if a dated record of that exists. */
  webinarRegisteredAt: number | null;
  /** Close "Webinar Date". */
  webinarDate: number | null;
  /** Answered calls the CRM has (`gf-call-*` records and click-to-call logs). */
  crmConnections: number[];
  /** Answered calls from Close's call activities. Undefined until pulled (only pulled when `needsCloseCallHistory`). */
  closeConnections?: number[];
}

/** J at go-live: the registration time, else the Webinar Date field, else `date_created`. Null if never registered. */
export function bootstrapWebinarJoinedAt(input: Pick<BootstrapInput, "webinarPipeline" | "webinarRegisteredAt" | "webinarDate" | "createdAt">): number | null {
  if (!isWebinarRegistration(input.webinarPipeline)) return null;
  return input.webinarRegisteredAt ?? input.webinarDate ?? input.createdAt;
}

export function bootstrapFacts(input: BootstrapInput): LeadFacts {
  const { webinarPipeline: _p, webinarRegisteredAt: _r, webinarDate: _d, crmConnections, closeConnections, ...rest } = input;
  return {
    ...rest,
    webinarJoinedAt: bootstrapWebinarJoinedAt(input),
    connections: [...crmConnections, ...(closeConnections ?? [])],
  };
}

/** Pull Close call history for this lead: its latest arrival is within the last 30 days. */
export function needsCloseCallHistory(input: BootstrapInput, now: number): boolean {
  const A = latestArrival(arrivalsOf(bootstrapFacts(input))).at;
  return now - A < CLOSE_CALL_HISTORY_WINDOW_MS;
}

/** Where the lead goes at go-live: `evaluate` with no memberships yet (shadow mode first, §4.5). */
export function bootstrapLead(input: BootstrapInput, now: number): { facts: LeadFacts; evaluation: Evaluation } {
  const facts = bootstrapFacts(input);
  return { facts, evaluation: evaluate(facts, [], now) };
}

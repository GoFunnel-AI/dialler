/**
 * Everything the list rules read, worked out once per evaluation from the lead's facts (plan §4.2).
 */
import { arrivalsOf, isUntriagedSelfBooking, latestArrival, pathOf, WEBINAR_BOOKING_CALENDAR, type Arrival, type Path } from "../arrivals.js";
import type { LeadFacts, SetFact } from "../facts.js";
import { is7frt, labelsOf, type Labels } from "../labels.js";

/** Lead statuses / Close status labels that take a lead off every list until the status changes (§8a.11, §8.10 default). */
export const EXIT_STATUSES = new Set(["bad fit", "not interested", "unqualified"]);

export interface Context {
  now: number;
  facts: LeadFacts;
  arrivals: Arrival[];
  latest: Arrival;
  /** A: the latest arrival. */
  A: number;
  /** J: when the lead joined the webinar list (A when a webinar self-booker has no registration date). Null off the webinar paths. */
  J: number | null;
  path: Path;
  labels: Labels;
  /** Sets whose call is still ahead and still booked. */
  liveBookings: SetFact[];
  /** The live booking that keeps a lead in the flow: untriaged, self-booked, call still ahead (§8.4 default). */
  untriagedFutureDirect: SetFact | null;
  /** A live booking other than an untriaged future self-booking: a global exit (§4.2). */
  setterLiveBooking: boolean;
  /** The latest set by `setAt`, or null. */
  latestSet: SetFact | null;
  /** When the deal was won: `wonAt`, else the call of the latest Won set. Null when never won. */
  wonAt: number | null;
  won: boolean;
  claimActive: boolean;
  /** A connection (answered call, or a claim) at or after A. */
  connectedSinceA: boolean;
  /** Gone, Do Not Call, or an exit status: off every list, Nurture included. */
  hardExit: "gone" | "dnc" | "exit_status" | null;
  /** Can be on a chain or webinar list (§4.2 "Who can be in the flow"). */
  inFlow: boolean;
  frt7: boolean;
}

/** Still booked, call still ahead. A booked set whose call time passed with no outcome is not live (§8a.13: no list). */
export function isLiveBooking(set: SetFact, now: number): boolean {
  return set.status === "Demo Booked" && set.demoAt > now;
}

export function contextOf(facts: LeadFacts, now: number, webinarCalendar: string | null = WEBINAR_BOOKING_CALENDAR): Context {
  const arrivals = arrivalsOf(facts);
  const latest = latestArrival(arrivals);
  const A = latest.at;

  const liveBookings = facts.sets.filter((s) => isLiveBooking(s, now));
  const untriagedFutureDirect = liveBookings.find(isUntriagedSelfBooking) ?? null;

  // A lead that returns while its own self-booking is still live and untriaged keeps that booking's path, so it
  // still heads for Direct Bookings (or Webinar Direct) after the return's Urgent / Speed To Lead, instead of an
  // opt-in or standard path whose lists a live booking keeps it off (which would leave it on no list).
  const bookingArrival = untriagedFutureDirect && latest.kind === "return" ? arrivals.findIndex((a) => a.set === untriagedFutureDirect) : -1;
  const path = bookingArrival >= 0 ? pathOf(arrivals.slice(0, bookingArrival + 1), facts, webinarCalendar) : pathOf(arrivals, facts, webinarCalendar);
  const J = path === "webinar" ? A : path === "webinar_direct" ? (facts.webinarJoinedAt ?? A) : null;
  const setterLiveBooking = liveBookings.some((s) => !isUntriagedSelfBooking(s));
  const latestSet = facts.sets.reduce<SetFact | null>((m, s) => (m === null || s.setAt >= m.setAt ? s : m), null);
  const wonSets = facts.sets.filter((s) => s.status === "Won");
  const wonAt = facts.wonAt ?? (wonSets.length ? Math.max(...wonSets.map((s) => s.demoAt)) : null);
  const won = wonAt !== null;
  const claimActive = facts.claim !== null && now < facts.claim.until;

  // A claim counts as a connection (§4.2 Claims).
  const touches = [...facts.connections, ...(facts.claim ? [facts.claim.at] : [])];
  const connectedSinceA = touches.some((t) => t >= A);

  const exit = (facts.exitStatus ?? "").trim().toLowerCase();
  const hardExit = facts.gone ? "gone" : facts.dnc ? "dnc" : EXIT_STATUSES.has(exit) ? "exit_status" : null;

  // Sets that block the flow: after a self-booking or webinar arrival, only sets made at or after A; otherwise any set.
  const freshStart = latest.kind === "self_booking" || latest.kind === "webinar";
  const blockingSets = facts.sets.filter((s) => (freshStart ? s.setAt >= A : true));
  // The exception: a live, untriaged self-booking with the call still ahead (§8.4 default).
  const setsOk = blockingSets.every((s) => s === untriagedFutureDirect || (isUntriagedSelfBooking(s) && isLiveBooking(s, now)));
  const inFlow = hardExit === null && !connectedSinceA && setsOk;

  return {
    now,
    facts,
    arrivals,
    latest,
    A,
    J,
    path,
    labels: labelsOf(facts),
    liveBookings,
    untriagedFutureDirect,
    setterLiveBooking,
    latestSet,
    wonAt,
    won,
    claimActive,
    connectedSinceA,
    hardExit,
    inFlow,
    frt7: is7frt(facts.campaignName),
  };
}

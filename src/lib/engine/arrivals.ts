/**
 * Arrivals and the path (plan §4.1, §4.4). The latest arrival sets A and the path.
 */
import { RETURN_GAP_MS } from "./constants.js";
import type { LeadFacts, SetFact } from "./facts.js";
import { isOptIn } from "./labels.js";

export type ArrivalKind = "first" | "return" | "self_booking" | "webinar";
export type Path = "webinar_direct" | "direct" | "webinar" | "optin" | "standard";

export interface Arrival {
  kind: ArrivalKind;
  at: number;
  /** The self-booking, for `self_booking`. */
  set?: SetFact;
}

/**
 * The calendar webinar self-bookers book on, once it is identified (§8.14: Raff confirmed a separate webinar
 * booking calendar, [@10:41]–[@10:44]). Null until then: a webinar self-booker is spotted by its previous arrival.
 */
export const WEBINAR_BOOKING_CALENDAR: string | null = null;

/**
 * Close "Webinar Evergreen Pipeline (Amplivert)" values that are a registration ([@11:34]). Close's choices carry an
 * emoji prefix ("🎟️ | Registered", "🎫 | VIP Registered"), so only the part after the last "|" is compared.
 */
export function isWebinarRegistration(pipelineStatus: string | null | undefined): boolean {
  const v = (pipelineStatus ?? "").split("|").pop()!.trim().toLowerCase();
  return v === "registered" || v === "vip registered";
}

/** Booked by the lead: Calendly sync or Book Them In. Close-only bookings have no `bookedVia` and count as setter bookings (§8.8 default). */
export function isSelfBooking(set: SetFact): boolean {
  return set.bookedVia === "calendly" || set.bookedVia === "direct";
}

/** Triaged: the "Triage Completed" disposition, or `bookedVia` switched to `setter` (§4.2). */
export function isTriaged(set: SetFact): boolean {
  return set.triaged === true || set.bookedVia === "setter";
}

export function isUntriagedSelfBooking(set: SetFact): boolean {
  return isSelfBooking(set) && !isTriaged(set);
}

/** Same-time arrivals: the more specific one is the later (a Calendly booking that creates the lead is a self-booking). */
const TIE_ORDER: Record<ArrivalKind | "funnel", number> = { first: 0, return: 1, webinar: 2, self_booking: 3, funnel: 4 };

/**
 * Every arrival, oldest first: the first arrival, dated returns (Close `lead.created` matches, and Funnels Entered
 * entries more than 30 minutes after the arrival before them), untriaged self-bookings (at `setAt`, §8.5 default)
 * and the webinar registration (at J, §8.9 default).
 *
 * A Funnels Entered entry within 30 minutes either side of another arrival is part of that arrival (the form a
 * self-booker or registrant filled just before booking is not a separate return).
 */
export function arrivalsOf(facts: LeadFacts): Arrival[] {
  type Item = { kind: ArrivalKind | "funnel"; at: number; set?: SetFact };
  const items: Item[] = [{ kind: "first", at: facts.createdAt }];
  for (const at of facts.returns) items.push({ kind: "return", at });
  for (const set of facts.sets) if (isUntriagedSelfBooking(set)) items.push({ kind: "self_booking", at: set.setAt, set });
  if (facts.webinarJoinedAt !== null) items.push({ kind: "webinar", at: facts.webinarJoinedAt });
  for (const e of facts.funnelsEntered) if (e.at !== null) items.push({ kind: "funnel", at: e.at });
  items.sort((a, b) => a.at - b.at || TIE_ORDER[a.kind] - TIE_ORDER[b.kind]);

  const anchored = items.filter((it) => it.kind !== "funnel").map((it) => it.at);
  const out: Arrival[] = [];
  let last = -Infinity;
  for (const it of items) {
    if (it.kind === "funnel") {
      // A funnel entry from before the lead existed, or within 30 minutes of the arrival before it, is that arrival.
      if (it.at < facts.createdAt || it.at - last <= RETURN_GAP_MS) continue;
      if (anchored.some((t) => Math.abs(t - it.at) <= RETURN_GAP_MS)) continue;
      out.push({ kind: "return", at: it.at });
    } else {
      out.push(it.set ? { kind: it.kind, at: it.at, set: it.set } : { kind: it.kind, at: it.at });
    }
    last = it.at;
  }
  return out;
}

export function latestArrival(arrivals: readonly Arrival[]): Arrival {
  return arrivals[arrivals.length - 1];
}

/**
 * The path, decided by the latest arrival (§4.1):
 * 1. `webinar_direct`: an untriaged self-booking on the webinar calendar or, until that calendar is identified,
 *    one whose previous arrival was a webinar registration (§8.14 default).
 * 2. `direct`: any other untriaged self-booking (§8.8 default: only `bookedVia` calendly or direct).
 * 3. `webinar`: a webinar registration.
 * 4. `optin`: Source says lead magnet, or Funnels Entered has a `lead-magnet:` entry.
 * 5. `standard`: anything else.
 */
export function pathOf(arrivals: readonly Arrival[], facts: LeadFacts, webinarCalendar: string | null = WEBINAR_BOOKING_CALENDAR): Path {
  const latest = latestArrival(arrivals);
  if (latest.kind === "self_booking") {
    const prev = arrivals[arrivals.length - 2];
    const onWebinarCalendar =
      webinarCalendar !== null ? latest.set?.calendar === webinarCalendar : prev?.kind === "webinar"; // §8.14 default
    return onWebinarCalendar ? "webinar_direct" : "direct";
  }
  if (latest.kind === "webinar") return "webinar";
  return isOptIn(facts) ? "optin" : "standard";
}

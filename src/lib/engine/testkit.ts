/** Test fixtures for the engine's tests (not used by the app). Fake people, 555-01xx phones. */
import { DAY_MS, HOUR_MS, MINUTE_MS } from "./constants.js";
import { evaluate, type Member } from "./evaluate.js";
import type { LeadFacts, SetFact } from "./facts.js";
import type { ListId } from "./lists.js";

/** 1 Dec 2026, 15:00 UTC. */
export const T0 = Date.UTC(2026, 11, 1, 15, 0, 0);
export const min = (n: number) => n * MINUTE_MS;
export const hr = (n: number) => n * HOUR_MS;
export const day = (n: number) => n * DAY_MS;

export function lead(over: Partial<LeadFacts> = {}): LeadFacts {
  return {
    leadId: "lead_dana_ortiz",
    createdAt: T0,
    returns: [],
    funnelsEntered: [],
    currentFunnel: null,
    source: "Organic",
    campaignName: null,
    webinarJoinedAt: null,
    sets: [],
    connections: [],
    claim: null,
    dnc: false,
    exitStatus: null,
    gone: false,
    wonAt: null,
    phone10: "2125550123",
    ...over,
  };
}

let n = 0;
export function set(over: Partial<SetFact> = {}): SetFact {
  n += 1;
  return { id: `set_${n}`, status: "Demo Booked", bookedVia: "setter", setAt: T0, demoAt: T0 + day(3), ...over };
}

/** The lists the lead should be on at `now`, sorted. */
export function lists(facts: LeadFacts, now: number, members: readonly Member[] = []): ListId[] {
  return evaluate(facts, members, now).target.map((h) => h.listId).sort();
}

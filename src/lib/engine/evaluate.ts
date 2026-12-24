/**
 * `evaluate(facts, members, now)` → `{ enter, exit, nextDueAt }` (plan §4.3). Pure: the same rules run live and
 * at go-live (bootstrap.ts).
 *
 * 1. Global exits: gone, Do Not Call, an exit status (off every list); an active claim (off every list but the
 *    claimant's Nurture); a live booking other than an untriaged self-booking with the call ahead (off every
 *    dialed list).
 * 2. Flow group (one list): the chain if the lead qualifies; otherwise, if no webinar list applies, post-booking.
 * 3. Webinar group (one list): Webinar Direct, then Webinar Opt-In/NS.
 * 4. Alongside: 7FRT and Nurture.
 */
import { CHAIN_END_MS, FIRST_WEEK_END_MS, RGA_DELAY_MS, SHOW_NO_CLOSE_DELAY_MS, SPEED_TO_LEAD_END_MS, URGENT_WINDOW_MS, WEBINAR_CHAIN_END_MS, WEBINAR_LIST_END_MS, WEBINAR_UNDER7_END_MS } from "./constants.js";
import type { LeadFacts } from "./facts.js";
import { groupOf, LISTS, type ListGroup, type ListId } from "./lists.js";
import { chainList, type Hit } from "./rules/chain.js";
import { contextOf, type Context } from "./rules/context.js";
import { frt7, nurture } from "./rules/parallel.js";
import { postList } from "./rules/post.js";
import { webinarList } from "./rules/webinar.js";

/** A current (not exited) membership. */
export interface Member {
  listId: ListId;
  /** Nurture only: whose list it is on. */
  owner?: string | null;
}

export interface Enter {
  listId: ListId;
  group: ListGroup;
  dueExitAt: number | null;
  owner?: string;
}

export type ExitReason =
  | "gone"
  | "dnc"
  | "exit_status"
  | "claimed"
  | "claim_ended"
  | "booked"
  | "won"
  | "connected"
  /** The rules no longer put the lead there: a window ended, it moved to the next list, triage, the call passed. */
  | "rules";

export interface Exit {
  listId: ListId;
  reason: ExitReason;
  owner?: string | null;
}

export interface Evaluation {
  enter: Enter[];
  exit: Exit[];
  /** The next time the answer can change by time alone (re-evaluate then), or null. */
  nextDueAt: number | null;
  /** Every list the lead should be on now. */
  target: Hit[];
  /** What the rules worked out, for `crm_engine_leads` and logs. */
  derived: {
    arrivedAt: number;
    arrivalKind: Context["latest"]["kind"];
    path: Context["path"];
    paid: boolean;
    labelSource: Context["labels"]["labelSource"];
    optedInto: string | null;
    webinarJoinedAt: number | null;
    inFlow: boolean;
  };
}

/** The lists the lead should be on now. */
export function targetLists(c: Context): Hit[] {
  if (c.hardExit) return [];
  if (c.claimActive) {
    const n = nurture(c);
    return n ? [n] : [];
  }
  const out: Hit[] = [];
  if (!c.setterLiveBooking) {
    const chain = chainList(c);
    const web = webinarList(c);
    const flow = chain ?? (web ? null : postList(c));
    if (flow) out.push(flow);
    if (web) out.push(web);
  }
  const f = frt7(c);
  if (f) out.push(f);
  return out;
}

function exitReason(c: Context, listId: ListId): ExitReason {
  if (c.hardExit) return c.hardExit;
  if (c.claimActive) return "claimed";
  if (listId === "nurture") return "claim_ended";
  const family = LISTS[listId].family;
  if ((family === "chain" || family === "webinar") && c.connectedSinceA) return "connected";
  if (c.setterLiveBooking || (listId === "frt7" && c.liveBookings.length > 0)) return "booked";
  if (c.won && listId !== "rga") return "won";
  return "rules";
}

/** Every time boundary that could change the answer; the earliest one after `now` is when to look again. */
function nextDue(c: Context): number | null {
  if (c.hardExit) return null;
  const t: number[] = [c.A + URGENT_WINDOW_MS, c.A + SPEED_TO_LEAD_END_MS, c.A + FIRST_WEEK_END_MS, c.A + CHAIN_END_MS];
  if (c.J !== null) t.push(c.J, c.J + WEBINAR_LIST_END_MS, c.J + WEBINAR_UNDER7_END_MS, c.J + WEBINAR_CHAIN_END_MS);
  for (const s of c.liveBookings) t.push(s.demoAt);
  if (c.latestSet) t.push(c.latestSet.demoAt + SHOW_NO_CLOSE_DELAY_MS);
  if (c.wonAt !== null) t.push(c.wonAt + RGA_DELAY_MS);
  if (c.facts.claim) t.push(c.facts.claim.until);
  const future = t.filter((x) => x > c.now);
  return future.length ? Math.min(...future) : null;
}

const key = (listId: ListId, owner: string | null | undefined) => `${listId}\u0000${listId === "nurture" ? (owner ?? "") : ""}`;

export function evaluate(facts: LeadFacts, members: readonly Member[], now: number, webinarCalendar?: string | null): Evaluation {
  const c = contextOf(facts, now, webinarCalendar);
  const target = targetLists(c);
  const want = new Map(target.map((h) => [key(h.listId, h.owner), h]));
  const have = new Set(members.map((m) => key(m.listId, m.owner)));

  const enter: Enter[] = target
    .filter((h) => !have.has(key(h.listId, h.owner)))
    .map((h) => ({ listId: h.listId, group: groupOf(h.listId), dueExitAt: h.dueExitAt, ...(h.owner ? { owner: h.owner } : {}) }));
  const exit: Exit[] = members
    .filter((m) => !want.has(key(m.listId, m.owner)))
    .map((m) => ({ listId: m.listId, reason: exitReason(c, m.listId), ...(m.listId === "nurture" ? { owner: m.owner ?? null } : {}) }));

  return {
    enter,
    exit,
    nextDueAt: nextDue(c),
    target,
    derived: {
      arrivedAt: c.A,
      arrivalKind: c.latest.kind,
      path: c.path,
      paid: c.labels.paid,
      labelSource: c.labels.labelSource,
      optedInto: c.labels.optedInto,
      webinarJoinedAt: c.J,
      inFlow: c.inFlow,
    },
  };
}

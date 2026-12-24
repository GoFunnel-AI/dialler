/**
 * The list engine's facts builder: turns one lead's `crm_*` rows into the `LeadFacts` the rules in
 * src/lib/engine read, and the rules' answer back into its `crm_engine_leads` row (the cached facts and
 * next_due_at). No database and no network: server/engineRun.ts reads the rows and writes the row.
 *
 * First look vs. later looks (plan §4.5): the first time the engine evaluates a lead (no `evaluated_at` yet, which
 * is every lead at go-live) it reads the lead from its history. After that, what the engine saw before is kept:
 * - J (webinar_joined_at): from history = Close "Webinar Date" (when it isn't in the future), else `date_created`
 *   (§4.5; Close keeps no dated registration). Later = the J already saved. A registration first seen now joins
 *   now ONLY when the engine already saw the lead's Close copy at an earlier evaluation (`close_seen_at`) and it
 *   wasn't a registration then. A lead evaluated before its Close copy existed is read from history when the copy
 *   lands, so a late copy never makes old registrants look brand new.
 * - Connections: every answered call the CRM has, plus the saved `connected_at` (which keeps the answered calls
 *   the go-live Close call-history import found: POST /api/engine/close-backfill?kind=calls, server/closeBackfill.ts).
 */

import { isWebinarRegistration } from "../src/lib/engine/arrivals.js";
import { CLAIM_HOLD_MS, RETURN_GAP_MS } from "../src/lib/engine/constants.js";
import type { Evaluation } from "../src/lib/engine/evaluate.js";
import type { FunnelEntry, LeadFacts, SetFact } from "../src/lib/engine/facts.js";
import { contextOf } from "../src/lib/engine/rules/context.js";
import { callableReason, national10, type UncallableCode } from "../src/lib/callable.js";
import type { CloseCopy, CloseValue, Contact, Lead, Opportunity } from "../src/types.js";

/** The lead fields the engine reads (engineRun.ts selects only these). */
export type EngineLeadData = Pick<
  Lead,
  | "createdAt"
  | "status"
  | "dnc"
  | "close"
  | "sourceDetail"
  | "campaignName"
  | "preCallDisposition"
  | "preCallDispositionAt"
  | "nurtureClaimedBy"
  | "nurtureClaimedUntil"
  | "nurtureTaggedAt"
>;

/** One lead's rows, as engineRun.ts reads them. */
export interface LeadRows {
  leadId: string;
  /** Null when the lead is no longer in crm_leads (deleted in the CRM). */
  lead: Partial<EngineLeadData> | null;
  /** Oldest first (by id). */
  contacts: Partial<Pick<Contact, "id" | "phone">>[];
  sets: Partial<Pick<Opportunity, "id" | "status" | "bookedVia" | "setAt" | "demoAt">>[];
  /** `at` of every call activity with outcome "answered" (dialer webhooks and click-to-call logs, §4.5). */
  answeredCalls: (string | null)[];
  /**
   * The lead's rows in crm_close_leads (its own, plus rows merged away from it to another CRM lead), and how many of
   * its own Close hasn't deleted or merged away. A lead that had Close leads and has none left is gone (§5.2). Leads
   * that never came from Close (total 0) are never gone this way.
   */
  closeLinks?: { total: number; live: number };
}

/** What the engine saved about the lead last time (crm_engine_leads), or null for a lead it has never seen. */
export interface CachedLead {
  evaluated_at: string | Date | null;
  webinar_joined_at: string | Date | null;
  connected_at: string | Date | null;
  claimed_by: string | null;
  /** When the engine first evaluated the lead with its Close copy, or null. */
  close_seen_at?: string | Date | null;
  /** The latest dated return the Close webhook recorded (a lead.created that matched this lead, §4.4). */
  returned_at?: string | Date | null;
}

/** Why the lead's phone can't go to the dialer (`not_in_dialer`), or "ok". */
export type PhoneState = "ok" | UncallableCode;

export interface BuiltFacts {
  facts: LeadFacts;
  phoneState: PhoneState;
  /** Why the phone can't go to the dialer, in words (shown on the "Not in dialer" chip), or null when it can. */
  phoneReason: string | null;
  /** No evaluation saved yet: J and connections come from the lead's history (§4.5). */
  firstLook: boolean;
  /** `crm_engine_leads.close_seen_at` after this evaluation. */
  closeSeenAt: number | null;
}

const OPP_STATUSES = new Set<SetFact["status"]>(["Demo Booked", "Demo Completed", "No Show", "Cancelled", "Rescheduled", "Won", "Lost"]);
const TRIAGE_COMPLETED = "triage-completed";

/** Epoch ms of an ISO string or Date, or null. */
export function ms(value: unknown): number | null {
  if (value instanceof Date) return Number.isFinite(value.getTime()) ? value.getTime() : null;
  if (typeof value !== "string" || !value.trim()) return null;
  const t = Date.parse(value);
  return Number.isFinite(t) ? t : null;
}

/** A Close value as one string ("" when empty). A multi-choice value is joined with ", ". */
export function text(value: CloseValue | null | undefined): string {
  if (Array.isArray(value)) return value.map((v) => String(v).trim()).filter(Boolean).join(", ");
  return typeof value === "string" ? value.trim() : "";
}

/**
 * Close "Funnels Entered" is one text field of " | "-separated entries ("organic:all-stages | lead-magnet:offer-playbook").
 * Close keeps no date per entry, so every entry is undated (it never counts as a dated return, §4.4).
 */
export function funnelEntries(value: CloseValue | null | undefined): FunnelEntry[] {
  const parts = Array.isArray(value) ? value.flatMap((v) => String(v).split("|")) : (value ?? "").split("|");
  return parts.map((p) => p.trim()).filter(Boolean).map((name) => ({ name, at: null }));
}

/**
 * Registered for the webinar: Close "Webinar Evergreen Pipeline (Amplivert)" is Registered / VIP Registered, or
 * Attended / VIP Attended (an attendee registered first; Webinar Opt-In/NS includes attendees until Phase 2, §8.15).
 */
export function webinarRegistered(pipeline: CloseValue | null | undefined): boolean {
  const v = text(pipeline);
  if (isWebinarRegistration(v)) return true;
  const last = v.split("|").pop()!.trim().toLowerCase();
  return last === "attended" || last === "vip attended";
}

/** The first phone the dialer can call (oldest contact first), else why the first phone can't be called. */
export function dialablePhone(contacts: LeadRows["contacts"]): { phone10: string | null; state: PhoneState; reason: string | null } {
  let first: { code: UncallableCode; message: string } | null = null;
  for (const c of contacts) {
    const phone = typeof c.phone === "string" ? c.phone : "";
    if (!phone.trim()) continue;
    // Do Not Call is the lead's own exit (facts.dnc), not a phone state.
    const reason = callableReason(phone);
    if (!reason) return { phone10: national10(phone), state: "ok", reason: null };
    first ??= reason;
  }
  const none = callableReason(null)!;
  return { phone10: null, state: (first ?? none).code, reason: (first ?? none).message };
}

function setsOf(rows: LeadRows): SetFact[] {
  const lead = rows.lead;
  const triagedAt = lead?.preCallDisposition === TRIAGE_COMPLETED ? ms(lead.preCallDispositionAt) : null;
  const out: SetFact[] = [];
  for (const s of rows.sets) {
    const setAt = ms(s.setAt);
    const demoAt = ms(s.demoAt);
    if (!s.id || setAt === null || demoAt === null || !OPP_STATUSES.has(s.status as SetFact["status"])) continue;
    out.push({
      id: s.id,
      status: s.status as SetFact["status"],
      bookedVia: s.bookedVia ?? null,
      setAt,
      demoAt,
      // "Triage Completed" is a lead-level pre-call disposition (src/lib/dispositions.ts): it triages the sets made
      // before it was tagged. `bookedVia: "setter"` also means triaged (arrivals.isTriaged).
      triaged: triagedAt !== null && triagedAt >= setAt,
      calendar: null,
    });
  }
  return out;
}

/**
 * The dated return the Close webhook recorded (§4.4), as the rules' `returns`. A return within 30 minutes of the
 * lead's first arrival or of a booking is part of that arrival, the same 30-minute rule Funnels Entered returns follow
 * (§4.4): e.g. a Calendly booking makes the CRM lead and Close creates its own lead for the same person a minute
 * later. Counting that as a return would turn a self-booker into a standard lead.
 */
export function datedReturns(cached: CachedLead | null, createdAt: number, sets: readonly SetFact[]): number[] {
  const at = ms(cached?.returned_at);
  if (at === null) return [];
  const near = (t: number) => Math.abs(at - t) <= RETURN_GAP_MS;
  if (near(createdAt) || sets.some((s) => near(s.setAt))) return [];
  return [at];
}

function claimOf(lead: LeadRows["lead"]): LeadFacts["claim"] {
  const by = (lead?.nurtureClaimedBy ?? "").trim();
  const until = ms(lead?.nurtureClaimedUntil);
  if (!by || until === null) return null;
  return { by, at: ms(lead?.nurtureTaggedAt) ?? until - CLAIM_HOLD_MS, until };
}

/** J (see the header). Null when the lead never registered. */
function webinarJoinedAt(close: CloseCopy | undefined, createdAt: number, cached: CachedLead | null, firstLook: boolean, now: number): number | null {
  if (!close || !webinarRegistered(close.webinarPipeline)) return null;
  const saved = firstLook ? null : ms(cached?.webinar_joined_at);
  if (saved !== null) return saved;
  // Seen with its Close copy before, not registered then: it registered since.
  if (!firstLook && ms(cached?.close_seen_at) !== null) return now;
  const date = ms(text(close.webinarDate));
  // A Webinar Date still ahead is the session, not the registration: it would put the arrival in the future.
  return date !== null && date <= now ? Math.max(date, createdAt) : createdAt;
}

export function buildFacts(rows: LeadRows, cached: CachedLead | null, now: number): BuiltFacts {
  const firstLook = !cached || ms(cached.evaluated_at) === null;
  const lead = rows.lead;
  const close = lead?.close;
  // An unreadable date counts as long ago: such a lead never lands on a time-boxed list by mistake.
  const createdAt = ms(lead?.createdAt) ?? 0;
  const phone = dialablePhone(rows.contacts);

  const connections = rows.answeredCalls.map(ms).filter((t): t is number => t !== null);
  const savedConnection = ms(cached?.connected_at);
  if (savedConnection !== null) connections.push(savedConnection);

  const sets = setsOf(rows);
  const links = rows.closeLinks;
  const facts: LeadFacts = {
    leadId: rows.leadId,
    createdAt,
    // Dated returns (a Close lead.created that matches this lead) come from the Close webhook (plan §5.2, §4.4).
    // Funnels Entered carries no dates, so it gives none.
    returns: datedReturns(cached, createdAt, sets),
    funnelsEntered: funnelEntries(close?.funnelsEntered),
    currentFunnel: text(close?.currentFunnel) || null,
    source: text(close?.source) || (lead?.sourceDetail ?? "").trim() || null,
    campaignName: text(close?.campaignName) || text(close?.skCampaignName) || (lead?.campaignName ?? "").trim() || null,
    webinarJoinedAt: webinarJoinedAt(close, createdAt, cached, firstLook, now),
    sets,
    connections,
    claim: claimOf(lead),
    dnc: lead?.dnc === true,
    exitStatus: lead?.status ?? null,
    // Deleted in the CRM, or every Close lead it came from was deleted or merged away in Close (§5.2).
    gone: lead === null || (!!links && links.total > 0 && links.live === 0),
    wonAt: null,
    phone10: phone.phone10,
  };
  const closeSeenAt = (firstLook ? null : ms(cached?.close_seen_at)) ?? (close ? now : null);
  return { facts, phoneState: phone.state, phoneReason: phone.reason, firstLook, closeSeenAt };
}

/** The crm_engine_leads row for this evaluation (column → value; times as ISO). */
export function engineLeadRow(built: BuiltFacts, evaluation: Evaluation, now: number) {
  const { facts } = built;
  const c = contextOf(facts, now);
  const iso = (t: number | null | undefined) => (t === null || t === undefined ? null : new Date(t).toISOString());
  const d = evaluation.derived;
  const direct = c.untriagedFutureDirect;
  return {
    lead_id: facts.leadId,
    arrived_at: iso(d.arrivedAt),
    arrival_kind: d.arrivalKind,
    chain_start_at: iso(d.arrivedAt),
    path: d.path,
    paid: d.paid,
    label_source: d.labelSource,
    opted_into: d.optedInto?.slice(0, 500) ?? null,
    webinar_joined_at: iso(facts.webinarJoinedAt),
    phone10: facts.phone10,
    phone_state: built.phoneState,
    live_booking: c.liveBookings.length > 0,
    live_booking_by_setter: c.setterLiveBooking,
    untriaged_future_direct: direct !== null,
    direct_set_at: iso(direct?.setAt),
    direct_demo_at: iso(direct?.demoAt),
    direct_calendar: direct?.calendar ?? null,
    latest_set_status: c.latestSet?.status ?? null,
    latest_set_demo_at: iso(c.latestSet?.demoAt),
    won_at: iso(c.wonAt),
    connected_at: iso(facts.connections.length ? Math.max(...facts.connections) : null),
    claimed_by: facts.claim?.by.slice(0, 200) ?? null,
    claimed_until: iso(facts.claim?.until),
    dnc: facts.dnc,
    exit_status: facts.exitStatus?.slice(0, 100) ?? null,
    gone: facts.gone,
    frt7: c.frt7,
    close_seen_at: iso(built.closeSeenAt),
    fail_count: 0,
    evaluated_at: iso(now),
    next_due_at: iso(evaluation.nextDueAt),
  };
}
export type EngineLeadRow = ReturnType<typeof engineLeadRow>;

/** One Close call activity, as GET activity/call/ gives it. */
export interface CloseCall {
  disposition?: string | null;
  activity_at?: string | null;
  date_created?: string | null;
}

/** When the lead last answered a Close call (disposition "answered"), or null. For the go-live history pull (§4.5). */
export function lastAnsweredCloseCall(calls: readonly CloseCall[]): number | null {
  let last: number | null = null;
  for (const c of calls) {
    if ((c.disposition ?? "").toLowerCase() !== "answered") continue;
    const at = ms(c.activity_at) ?? ms(c.date_created);
    if (at !== null && (last === null || at > last)) last = at;
  }
  return last;
}

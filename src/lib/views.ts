import { byId, forLead } from "./byLead.js";
import { civilInET } from "./format.js";
import { tzForPhone, withinBusinessHours } from "./leadTz.js";
import type { Activity, CrmState, Lead, Opportunity } from "../types";
import { isMissedInbound } from "./callLabels.js";

export type DotKind = "neutral" | "red" | "green" | "warn";
export type ViewGroup =
  | "setter"
  | "urgent"
  | "speed"
  | "resourceOptIn"
  | "directBookings"
  | "nurture"
  | "webinar"
  | "working"
  | "rebooking"
  | "textEmail"
  | "rga";
export type SortDir = "asc" | "desc";
export type SortBy = "name" | "created" | "demo" | "last";

export interface SmartView {
  id: string;
  name: string;
  dot: DotKind;
  group: ViewGroup;
  sortBy?: SortBy;
  sortDir?: SortDir;
  /** If "red", the sidebar count badge renders in red to signal urgency. */
  badgeTone?: "red" | "neutral";
  match: (lead: Lead, state: CrmState, now: Date, me: string) => boolean;
}

export const URGENT_WINDOW_MS = 3 * 60 * 1000;
export const URGENT_WARNING_MS = 30 * 1000;

export interface SmartGroup {
  id: ViewGroup;
  label: string;
}

// Walkthrough priority order (17 Dec correction). Each top-level group is
// what the sidebar renders; Urgent, Speed To Lead, Resource Opt-Ins, and
// Direct Bookings used to share the "speed" group — the walkthrough wants
// them separated so each has its own sidebar heading. Revival list deleted.
export const GROUPS: SmartGroup[] = [
  { id: "setter", label: "Setter Views" },
  { id: "urgent", label: "Urgent Dials 3m" },
  { id: "speed", label: "Speed To Lead" },
  { id: "resourceOptIn", label: "Resource Opt-Ins" },
  { id: "directBookings", label: "Direct Bookings" },
  { id: "nurture", label: "Nurture / Callback / WhatsApp" },
  { id: "webinar", label: "Webinar Intensive" },
  { id: "working", label: "Working Lists" },
  { id: "rebooking", label: "Rebooking" },
  { id: "textEmail", label: "Text & Email" },
  { id: "rga", label: "RGA · Signed Clients" },
];

/** True when the lead's local time is between 8 AM and 7 PM — the common
 *  rule Raff laid down on 17 Dec for every calling smart list. Any list a
 *  setter dials from runs this on top of its normal filter so leads only
 *  appear while they're actually callable in their own time zone. */
function leadLocallyCallable(leadId: string, state: CrmState, now: Date): boolean {
  const contact = forLead(state.contacts, leadId)[0];
  if (!contact?.phone) return true;
  return withinBusinessHours(tzForPhone(contact.phone), now);
}

function sameETCivilDay(iso: string, now: Date): boolean {
  const target = civilInET(new Date(iso));
  const today = civilInET(now);
  return target.y === today.y && target.m === today.m && target.d === today.d;
}

export function latestByLead(activities: Activity[], now = new Date()): Map<string, Activity> {
  const cutoff = now.getTime();
  const sorted = [...activities].sort((a, b) => +new Date(b.at) - +new Date(a.at));
  const map = new Map<string, Activity>();
  for (const activity of sorted) {
    if (new Date(activity.at).getTime() > cutoff) continue;
    if (!map.has(activity.leadId)) map.set(activity.leadId, activity);
  }
  return map;
}

export function primaryOpp(leadId: string, opportunities: Opportunity[]): Opportunity | undefined {
  return [...forLead(opportunities, leadId)]
    .sort((a, b) => +new Date(b.setAt) - +new Date(a.setAt))[0];
}

function leadOpps(leadId: string, state: CrmState): readonly Opportunity[] {
  return forLead(state.opportunities, leadId);
}

function hasCallBy(leadId: string, state: CrmState): boolean {
  return forLead(state.activities, leadId).some((a) => a.kind === "call");
}

function hoursSince(iso: string, now: Date): number {
  return (now.getTime() - new Date(iso).getTime()) / 3600_000;
}

const PAID_SOURCES = new Set(["facebook", "instagram", "youtube"]);
const ORGANIC_OR_PAID = new Set([...PAID_SOURCES, "organic"]);

export const SMART_VIEWS: SmartView[] = [
  {
    id: "todays-sets",
    name: "Today's Sets",
    dot: "green",
    group: "setter",
    sortBy: "demo",
    sortDir: "asc",
    match: (lead, state, now, me) =>
      lead.setter === me && leadOpps(lead.id, state).some((opp) => sameETCivilDay(opp.setAt, now)),
  },
  {
    id: "my-future-sets",
    name: "My Future Sets",
    dot: "green",
    group: "setter",
    sortBy: "demo",
    sortDir: "asc",
    match: (lead, state, now, me) => {
      if (lead.setter !== me && lead.owner !== me) return false;
      return leadOpps(lead.id, state).some(
        (opp) => opp.status === "Demo Booked" && new Date(opp.demoAt).getTime() > now.getTime(),
      );
    },
  },
  {
    id: "my-non-dispositioned",
    name: "My Non-Dispositioned",
    dot: "warn",
    group: "setter",
    sortBy: "last",
    sortDir: "desc",
    match: (lead, state, _now, me) =>
      forLead(state.activities, lead.id).some(
        (a) => a.kind === "call" && a.user === me && (!a.outcome || a.outcome === "attempted"),
      ),
  },
  {
    id: "unconfirmed-sets",
    name: "Unconfirmed",
    dot: "warn",
    badgeTone: "red",
    group: "setter",
    sortBy: "demo",
    sortDir: "asc",
    match: (lead, state, _now, me) => {
      if (lead.setter !== me && lead.owner !== me) return false;
      return leadOpps(lead.id, state).some((opp) => {
        if (opp.status !== "Demo Booked") return false;
        // Any opp that isn't explicitly Confirmed counts — covers Unconfirmed
        // and Reschedule Requested in the richer status model.
        if (opp.confirmationStatus) return opp.confirmationStatus !== "Confirmed";
        return opp.confirmed === false;
      });
    },
  },

  {
    id: "urgent-dials-3m",
    name: "Urgent Dials 3m",
    dot: "red",
    badgeTone: "red",
    group: "urgent",
    sortBy: "created",
    sortDir: "asc",
    match: (lead, state, now) => {
      const nowMs = now.getTime();
      const hasCall = hasCallBy(lead.id, state);
      if (!hasCall) {
        const ageMs = nowMs - new Date(lead.createdAt).getTime();
        if (ageMs >= 0 && ageMs <= URGENT_WINDOW_MS) return true;
      }
      return forLead(state.tasks, lead.id).some((task) => {
        if (task.completed) return false;
        if (!/callback/i.test(task.text)) return false;
        const diff = new Date(task.dueAt).getTime() - nowMs;
        return diff <= URGENT_WINDOW_MS && diff >= -5_000;
      });
    },
  },
  {
    id: "speed-to-lead-all",
    name: "Speed To Lead (<24 Hr)",
    dot: "green",
    group: "speed",
    sortBy: "created",
    sortDir: "desc",
    match: (lead, state, now) =>
      hoursSince(lead.createdAt, now) <= 24 && leadLocallyCallable(lead.id, state, now),
  },
  {
    id: "opt-in-leads",
    name: "Resource Opt-Ins",
    dot: "neutral",
    group: "resourceOptIn",
    sortBy: "created",
    sortDir: "desc",
    // 17 Dec correction: exclude any lead that already has an opportunity —
    // Raff only wants fresh opt-ins the setter hasn't booked yet.
    match: (lead, state, now) =>
      lead.leadMagnet === true &&
      leadOpps(lead.id, state).length === 0 &&
      leadLocallyCallable(lead.id, state, now),
  },

  {
    id: "my-callback-nurture",
    name: "Nurture / Callback / WhatsApp",
    dot: "neutral",
    group: "nurture",
    sortBy: "last",
    sortDir: "desc",
    match: (lead, _state, now, me) => {
      if (!lead.nurtureTaggedAt) return false;
      // Mine: either I nurtured it, or the 24-hr lock still points at me.
      const lockedToMe =
        lead.nurtureClaimedBy === me &&
        !!lead.nurtureClaimedUntil &&
        new Date(lead.nurtureClaimedUntil).getTime() > now.getTime();
      if (lockedToMe) return true;
      if (lead.owner !== me && lead.setter !== me) return false;
      return hoursSince(lead.nurtureTaggedAt, now) < 7 * 24;
    },
  },
  {
    id: "shared-nurture",
    name: "Shared Nurture",
    dot: "neutral",
    group: "nurture",
    sortBy: "last",
    sortDir: "asc",
    match: (lead, _state, now, me) => {
      if (!lead.nurtureTaggedAt) return false;
      // Hide from Shared while someone else still holds the 24-hr lock.
      if (
        lead.nurtureClaimedBy &&
        lead.nurtureClaimedBy !== me &&
        lead.nurtureClaimedUntil &&
        new Date(lead.nurtureClaimedUntil).getTime() > now.getTime()
      ) {
        return false;
      }
      return hoursSince(lead.nurtureTaggedAt, now) >= 7 * 24;
    },
  },

  {
    id: "direct-bookings-no-triage",
    name: "Direct Bookings (No Triage)",
    dot: "red",
    group: "directBookings",
    sortBy: "demo",
    sortDir: "asc",
    match: (lead, state, now) =>
      leadOpps(lead.id, state).some((opp) => opp.bookedVia === "direct") &&
      !hasCallBy(lead.id, state) &&
      leadLocallyCallable(lead.id, state, now),
  },
  {
    id: "organic-under-7",
    name: "Organic Leads (<7 Days)",
    dot: "green",
    group: "working",
    sortBy: "created",
    sortDir: "desc",
    match: (lead, state, now) =>
      lead.channel === "organic" &&
      hoursSince(lead.createdAt, now) < 7 * 24 &&
      leadLocallyCallable(lead.id, state, now),
  },
  {
    id: "paid-under-7",
    name: "Paid Leads (<7 Days)",
    dot: "green",
    group: "working",
    sortBy: "created",
    sortDir: "desc",
    match: (lead, state, now) =>
      lead.channel === "paid" &&
      hoursSince(lead.createdAt, now) < 7 * 24 &&
      leadLocallyCallable(lead.id, state, now),
  },
  {
    id: "ns-ca-rs",
    name: "NS / CA / RS",
    dot: "red",
    group: "rebooking",
    sortBy: "demo",
    sortDir: "asc",
    match: (lead, state, now) =>
      leadOpps(lead.id, state).some(
        (o) => o.status === "No Show" || o.status === "Cancelled" || o.status === "Rescheduled",
      ) && leadLocallyCallable(lead.id, state, now),
  },
  {
    id: "organic-paid-7-30",
    name: "Organic / Paid (7–30 Days)",
    dot: "warn",
    group: "working",
    sortBy: "created",
    sortDir: "desc",
    match: (lead, state, now) => {
      if (!ORGANIC_OR_PAID.has(lead.source)) return false;
      const h = hoursSince(lead.createdAt, now);
      return h >= 7 * 24 && h <= 30 * 24 && leadLocallyCallable(lead.id, state, now);
    },
  },
  {
    id: "tz-relevant",
    name: "Time Zone Relevant",
    dot: "green",
    group: "working",
    sortBy: "created",
    sortDir: "desc",
    match: (lead, state, now) => {
      const contact = forLead(state.contacts, lead.id)[0];
      if (!contact?.phone) return false;
      return withinBusinessHours(tzForPhone(contact.phone), now);
    },
  },
  {
    id: "seven-frt-lifetime",
    name: "7FRT Lifetime",
    dot: "neutral",
    group: "working",
    sortBy: "created",
    sortDir: "asc",
    match: (lead) => lead.program === "7FRT Lifetime",
  },
  {
    id: "show-no-close-14",
    name: "Show, No Close (14 Days+)",
    dot: "warn",
    group: "rebooking",
    sortBy: "demo",
    sortDir: "desc",
    match: (lead, state, now) => {
      const opps = leadOpps(lead.id, state);
      if (opps.some((o) => o.status === "Won" || o.status === "Lost")) return false;
      return opps.some(
        (o) => o.status === "Demo Completed" && hoursSince(o.demoAt, now) >= 14 * 24,
      ) && leadLocallyCallable(lead.id, state, now);
    },
  },
  // Dec 2026 consolidation (Raff): the two separate Text / Email Response
  // and Text / Email Opened views were merged into a single Positive EM/TXT
  // list. One smart list for anything positive on text or email so the
  // setter doesn't miss warm signals split across two lists.
  {
    id: "positive-em-txt",
    name: "Positive EM/TXT",
    dot: "green",
    group: "textEmail",
    sortBy: "last",
    sortDir: "desc",
    match: (lead, state, now) =>
      forLead(state.activities, lead.id).some(
        (a) =>
          (a.direction === "inbound" && (a.kind === "sms" || a.kind === "email") && hoursSince(a.at, now) <= 7 * 24) ||
          a.signal === "email-open",
      ) && leadLocallyCallable(lead.id, state, now),
  },

  {
    id: "webinar-direct-bookings",
    name: "Webinar [Direct Bookings]",
    dot: "green",
    group: "webinar",
    sortBy: "demo",
    sortDir: "asc",
    match: (lead, state) =>
      lead.isWebinar === true && leadOpps(lead.id, state).some((o) => o.bookedVia === "direct"),
  },
  {
    id: "webinar-nb",
    name: "Webinar [Show/NB]",
    dot: "warn",
    group: "webinar",
    sortBy: "created",
    sortDir: "desc",
    match: (lead, state) => lead.isWebinar === true && leadOpps(lead.id, state).length === 0,
  },
  {
    id: "webinar-optin-ns",
    name: "Webinar [Opt-In/NS]",
    dot: "neutral",
    group: "webinar",
    sortBy: "created",
    sortDir: "desc",
    match: (lead, state) => {
      if (!lead.isWebinar) return false;
      const opps = leadOpps(lead.id, state);
      if (opps.length === 0) return true;
      return opps.some((o) => o.status === "No Show");
    },
  },

  // 17 Dec correction: the 30–90+ Day Engagement Revival list is removed
  // from the walkthrough. Raff doesn't want it in the sidebar.

  {
    id: "rga-signed-clients",
    name: "RGA Signed Clients",
    dot: "green",
    group: "rga" as ViewGroup,
    sortBy: "last",
    sortDir: "desc",
    match: (lead, state) =>
      leadOpps(lead.id, state).some((o) => o.status === "Won"),
  },
  // Dec 2026 (Raff): the Signed Clients · Referral List smart list was
  // removed. The $2,000 Add Referral action still lives on each signed
  // client's Lead Page, and RGA Signed Clients (above) remains intact.
];

/**
 * Smart lists hidden from everyone except the nurture lock owner during the
 * 24-hr hold. Keep My Callback / Nurture visible to the owner (and Shared
 * Nurture takes its own lock check), but keep shared speed / working lists
 * clear so no two setters race onto the same lead.
 */
const NURTURE_SHARED_VIEWS = new Set<string>([
  "urgent-dials-3m",
  "speed-to-lead-all",
  "opt-in-leads",
  "direct-bookings-no-triage",
  "organic-under-7",
  "paid-under-7",
  "organic-paid-7-30",
  "tz-relevant",
  "seven-frt-lifetime",
  "ns-ca-rs",
  "show-no-close-14",
  "positive-em-txt",
  "webinar-direct-bookings",
  "webinar-nb",
  "webinar-optin-ns",
]);

function nurtureLockHidesFromMe(lead: Lead, now: Date, me: string, viewId: string): boolean {
  if (!NURTURE_SHARED_VIEWS.has(viewId)) return false;
  if (!lead.nurtureClaimedBy || !lead.nurtureClaimedUntil) return false;
  if (new Date(lead.nurtureClaimedUntil).getTime() <= now.getTime()) return false;
  return lead.nurtureClaimedBy !== me;
}

export function leadsInView(view: SmartView, state: CrmState, now = new Date(), me = ""): Lead[] {
  return state.leads.filter(
    (lead) => view.match(lead, state, now, me) && !nurtureLockHidesFromMe(lead, now, me, view.id),
  );
}

/** The sidebar redraws often: a count is reused this long while the records are the same. */
const COUNT_FRESH_MS = 5_000;
type CountedFrom = Pick<CrmState, "leads" | "contacts" | "opportunities" | "tasks" | "activities">;
const counted = new Map<string, { from: CountedFrom; at: number; n: number }>();

export function viewCount(view: SmartView, state: CrmState, now = new Date(), me = ""): number {
  const key = `${view.id}|${me}`;
  const had = counted.get(key);
  const age = had ? now.getTime() - had.at : NaN;
  if (
    had &&
    age >= 0 &&
    age < COUNT_FRESH_MS &&
    had.from.leads === state.leads &&
    had.from.contacts === state.contacts &&
    had.from.opportunities === state.opportunities &&
    had.from.tasks === state.tasks &&
    had.from.activities === state.activities
  ) {
    return had.n;
  }
  const n = leadsInView(view, state, now, me).length;
  const { leads, contacts, opportunities, tasks, activities } = state;
  counted.set(key, { from: { leads, contacts, opportunities, tasks, activities }, at: now.getTime(), n });
  return n;
}

/** Return the detection for the Revival "signal" shown on the lead row. */
export function revivalSignal(leadId: string, state: CrmState, now = new Date()): { label: string; at: string } | null {
  const windowStart = now.getTime() - 30 * 24 * 3600_000;
  let best: { label: string; at: string } | null = null;
  for (const a of forLead(state.activities, leadId)) {
    const t = new Date(a.at).getTime();
    if (t < windowStart) continue;
    let label: string | null = null;
    if (a.signal === "email-open") label = "Email opened";
    else if (a.signal === "webinar-registered") label = "Registered for webinar";
    else if (a.kind === "sms" && a.direction === "inbound") label = "Text reply";
    else if (a.kind === "email" && a.direction === "inbound") label = "Email reply";
    if (!label) continue;
    if (!best || new Date(best.at).getTime() < t) best = { label, at: a.at };
  }
  return best;
}

/** How long a text, email or call from a lead keeps them in the Inbox. */
const REACHED_OUT_MS = 48 * 3600_000;

/** Leads who texted, emailed or called us (picked up or not) in the last 48 hours. */
export function reachedOutLeadIds(activities: Activity[], now = new Date()): Set<string> {
  const since = now.getTime() - REACHED_OUT_MS;
  const ids = new Set<string>();
  for (const a of activities) {
    if (a.direction !== "inbound" || (a.kind !== "sms" && a.kind !== "email" && a.kind !== "call")) continue;
    const t = new Date(a.at).getTime();
    if (t >= since && t <= now.getTime()) ids.add(a.leadId);
  }
  return ids;
}

export function inboxLeads(state: CrmState, now = new Date()): Lead[] {
  const latest = latestByLead(state.activities, now);
  // Whoever texted, emailed or called in the last 48 hours is in the Inbox,
  // whatever their status, and never pushed out by the 31-row cap.
  const reachedOut = reachedOutLeadIds(state.activities, now);
  // Unconfirmed-set leads live at the top of the inbox as "Needs Confirming"
  // items so the setter can clear them quickly.
  const unconfirmedLeadIds = new Set<string>();
  for (const opp of state.opportunities) {
    if (opp.status !== "Demo Booked") continue;
    const isUnconfirmed = opp.confirmationStatus
      ? opp.confirmationStatus !== "Confirmed"
      : opp.confirmed === false;
    if (isUnconfirmed) unconfirmedLeadIds.add(opp.leadId);
  }
  const normal = state.leads
    .filter((lead) => lead.status === "Potential" || lead.status === "Qualified" || reachedOut.has(lead.id))
    .filter((lead) => !unconfirmedLeadIds.has(lead.id))
    .map((lead) => ({
      lead,
      t: latest.get(lead.id) ? new Date(latest.get(lead.id)!.at).getTime() : 0,
    }))
    .sort((a, b) => b.t - a.t || a.lead.name.localeCompare(b.lead.name))
    .filter((row, i) => i < 31 || reachedOut.has(row.lead.id))
    .map((row) => row.lead);
  const unconfirmed = [...unconfirmedLeadIds]
    .map((id) => byId(state.leads, id))
    .filter((l): l is Lead => !!l);
  return [...unconfirmed, ...normal];
}

export function leadIsUnconfirmedSet(state: CrmState, leadId: string): boolean {
  return leadOpps(leadId, state).some((opp) => {
    if (opp.status !== "Demo Booked") return false;
    return opp.confirmationStatus ? opp.confirmationStatus !== "Confirmed" : opp.confirmed === false;
  });
}

export function unreadCount(state: CrmState, now = new Date()): number {
  const since = now.getTime() - 48 * 3600_000;
  const ids = new Set<string>();
  for (const activity of state.activities) {
    if (
      (((activity.kind === "sms" || activity.kind === "email") && activity.direction === "inbound") || isMissedInbound(activity)) &&
      new Date(activity.at).getTime() >= since
    ) {
      ids.add(activity.leadId);
    }
  }
  return ids.size;
}

export function getList(key: string, state: CrmState, now = new Date(), me = ""): { title: string; leads: Lead[]; view?: SmartView } {
  if (key === "inbox") return { title: "Inbox", leads: inboxLeads(state, now) };
  if (key === "leads" || key === "") return { title: "Leads", leads: state.leads };
  if (key.startsWith("view:")) {
    const view = SMART_VIEWS.find((v) => v.id === key.slice(5));
    if (!view) return { title: "Leads", leads: [] };
    return { title: view.name, leads: leadsInView(view, state, now, me), view };
  }
  return { title: "Leads", leads: state.leads };
}

export function findView(id: string): SmartView | undefined {
  return SMART_VIEWS.find((view) => view.id === id);
}

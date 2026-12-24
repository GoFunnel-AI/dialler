import { byId } from "./byLead";
import type { BookedVia, CrmState, Opportunity, OppStatus } from "../types";
import { partsET, shiftCivil, weekdayIndex, zonedETISO } from "./format";
import { setIsConfirmed } from "./sets";

/**
 * Calendar renders three visually distinct event families, each with its own rule
 * for the FILL colour and the thin LEFT EDGE accent:
 *
 *   SALES CALLS (bookings)
 *     fill  = booking type  — yellow (triaged), orange (outbound), blue (direct)
 *     edge  = confirmation  — green (confirmed), red (unconfirmed), grey (closed-out)
 *
 *   TEAM MEETINGS
 *     fill + edge = purple
 *
 *   PERSONAL BLOCKS (power dial, lunch, admin, learning, out, 1-1 etc.)
 *     fill  = faint translucent neutral with a subtle diagonal hatch
 *     edge  = faint neutral
 *     label = always literally "Block" (never the underlying event name)
 */

export type BookingKind =
  | "booking-triaged"
  | "booking-outbound"
  | "booking-direct"
  | "booking-closed"; // completed / no-show / rescheduled — muted
export type MeetingKind = "huddle" | "training" | "pipeline";
export type BlockKind = "block";
export type EventType = BookingKind | MeetingKind | BlockKind;

export type EventFamily = "booking" | "meeting" | "block";

export interface EventKindMeta {
  label: string;
  family: EventFamily;
  fill: string;
  text: string;
}

/** Booking confirmation states drive the thin left edge accent. */
export type EdgeKind = "edge-confirmed" | "edge-unconfirmed" | "edge-closed" | "edge-meeting" | "edge-block";

export const EDGE_COLORS: Record<EdgeKind, string> = {
  "edge-confirmed": "#30d158",
  "edge-unconfirmed": "#ff453a",
  "edge-closed": "#8e8e93",
  "edge-meeting": "#bf5af2",
  "edge-block": "rgba(235, 235, 245, 0.32)",
};

// 17 Dec correction from the walkthrough: Team = purple, Triage = yellow,
// Outbound = BLUE (was orange), Direct = TEAL (was blue). Left-edge keeps
// green=confirmed / red=unconfirmed on top of these fills.
export const EVENT_KINDS: Record<EventType, EventKindMeta> = {
  "booking-triaged": { label: "Triaged", family: "booking", fill: "rgba(255, 204, 0, 0.34)", text: "#fff4b8" },
  "booking-outbound": { label: "Outbound", family: "booking", fill: "rgba(10, 132, 255, 0.34)", text: "#9ec5ff" },
  "booking-direct": { label: "Direct", family: "booking", fill: "rgba(48, 209, 184, 0.34)", text: "#b3f0e3" },
  "booking-closed": { label: "Closed out", family: "booking", fill: "rgba(142, 142, 147, 0.22)", text: "#e5e7eb" },
  huddle: { label: "Team Meeting", family: "meeting", fill: "rgba(191, 90, 242, 0.3)", text: "#eadaff" },
  training: { label: "Team Meeting", family: "meeting", fill: "rgba(191, 90, 242, 0.3)", text: "#eadaff" },
  pipeline: { label: "Team Meeting", family: "meeting", fill: "rgba(191, 90, 242, 0.3)", text: "#eadaff" },
  block: { label: "Block", family: "block", fill: "rgba(142, 142, 147, 0.18)", text: "rgba(235, 235, 245, 0.72)" },
};

/** Legend groupings for the top legend bar. */
export const EDGE_LEGEND: { id: "edge-confirmed" | "edge-unconfirmed"; label: string }[] = [
  { id: "edge-confirmed", label: "Confirmed" },
  { id: "edge-unconfirmed", label: "Unconfirmed" },
];

/** Only the kinds the CRM saves: team meetings and time blocks are not saved yet. */
export const FILL_LEGEND: { id: BookingKind; label: string }[] = [
  { id: "booking-triaged", label: "Triaged" },
  { id: "booking-outbound", label: "Outbound" },
  { id: "booking-direct", label: "Direct" },
];

export interface CalEvent {
  id: string;
  /** Rep this event belongs to — bookings mirror to both closer + setter; blocks only sit on one rep. */
  rep?: string;
  title: string;
  type: EventType;
  edge: EdgeKind;
  startISO: string;
  endISO: string;
  leadId?: string;
  leadName?: string;
  closer?: string;
  setter?: string;
  oppId?: string;
  oppStatus?: OppStatus;
  confirmed?: boolean;
  bookedVia?: BookedVia;
  /** Typed into the closer's Google Calendar: shown here, not saved as a set. */
  fromGoogle?: boolean;
  /** For team meetings: attendee group so views can filter. */
  attendees?: "all" | "setters" | "closers";
}

export const DAY_START_HOUR = 7;
export const DAY_END_HOUR = 21;

export function hoursInView(): number {
  return DAY_END_HOUR - DAY_START_HOUR;
}

export function eventMinutesFromStart(iso: string): number {
  const p = partsET(new Date(iso));
  return (p.hour - DAY_START_HOUR) * 60 + p.minute;
}

export function eventDurationMinutes(ev: CalEvent): number {
  return Math.max(15, (new Date(ev.endISO).getTime() - new Date(ev.startISO).getTime()) / 60_000);
}

export function sameCivilDay(iso: string, civil: { y: number; m: number; d: number }): boolean {
  const p = partsET(new Date(iso));
  return p.y === civil.y && p.m === civil.m && p.d === civil.d;
}

export function startOfWeekET(now: Date): { y: number; m: number; d: number } {
  const p = partsET(now);
  const dow = weekdayIndex(p.y, p.m, p.d);
  const mondayOffset = dow === 0 ? -6 : 1 - dow;
  return shiftCivil(p.y, p.m, p.d, mondayOffset);
}

export function daysOfWeek(start: { y: number; m: number; d: number }): { y: number; m: number; d: number }[] {
  return Array.from({ length: 7 }, (_, i) => shiftCivil(start.y, start.m, start.d, i));
}

/** Only the events of the week shown, so the day columns don't go through every call ever booked. */
export function eventsInWeek(events: CalEvent[], start: { y: number; m: number; d: number }): CalEvent[] {
  const end = shiftCivil(start.y, start.m, start.d, 7);
  const from = Date.parse(zonedETISO(start.y, start.m, start.d, 0, 0));
  const to = Date.parse(zonedETISO(end.y, end.m, end.d, 0, 0));
  return events.filter((ev) => {
    const at = Date.parse(ev.startISO);
    return at >= from && at < to;
  });
}

/** What the legend's labels narrow the calendar to; null = everything. */
export interface CalendarFilter {
  edge: "edge-confirmed" | "edge-unconfirmed" | "unclaimed" | null;
  fill: BookingKind | null;
}

/** Unclaimed: an open call on a lead no setter has claimed, dialed or booked yet. */
export function matchesFilter(ev: CalEvent, { edge, fill }: CalendarFilter): boolean {
  if (fill && ev.type !== fill) return false;
  if (edge === "unclaimed") return ev.type !== "booking-closed" && !ev.setter && !ev.fromGoogle;
  return !edge || ev.edge === edge;
}

/** Sets whose call time has been dealt with: drawn greyed out, not as an upcoming call. */
const SETTLED = new Set<OppStatus>(["No Show", "Demo Completed", "Won", "Cancelled", "Rescheduled"]);

function bookingKindForOpp(opp: { status: OppStatus; bookedVia?: BookedVia }): BookingKind {
  if (SETTLED.has(opp.status)) return "booking-closed";
  if (opp.bookedVia === "phoneSetter" || opp.bookedVia === "dmSetter" || opp.bookedVia === "outbound") {
    return "booking-outbound";
  }
  if (opp.bookedVia === "direct" || opp.bookedVia === "calendly") return "booking-direct";
  return "booking-triaged"; // setter-triaged by default
}

function edgeForOpp(opp: Pick<Opportunity, "status" | "confirmed" | "confirmationStatus">): EdgeKind {
  if (SETTLED.has(opp.status)) return "edge-closed";
  // Same confirmed rule as the Unconfirmed view: confirmationStatus first.
  return setIsConfirmed(opp) ? "edge-confirmed" : "edge-unconfirmed";
}

/** Block label is ALWAYS literally "Block" — the underlying event name is suppressed. */
export function bookingTitle(lead: string, setter: string, closer: string): string {
  const s = setter ? setter.split(" ")[0] : "";
  const c = closer ? closer.split(" ")[0] : "";
  if (s && c) return `${lead} · ${s} → ${c}`;
  if (c) return `${lead} → ${c}`;
  if (s) return `${lead} · ${s}`;
  return lead;
}

/**
 * Every calendar event: one booking per saved set (opportunity) with a call
 * time. Team meetings and personal time blocks are not saved in the CRM yet,
 * so none are made up here.
 */
export function buildCalendarEvents(state: CrmState): CalEvent[] {
  const events: CalEvent[] = [];
  let nId = 1;
  const id = () => `cal-${nId++}`;

  const demoLikeStatuses = new Set<OppStatus>([
    "Demo Booked",
    "Demo Completed",
    "Won", // a call that showed and closed (post-call outcome) stays where it happened
    "No Show",
    "Cancelled",
    "Rescheduled",
  ]);

  // Bookings
  for (const opp of state.opportunities) {
    if (!demoLikeStatuses.has(opp.status)) continue;
    if (!opp.demoAt) continue;
    const lead = byId(state.leads, opp.leadId);
    if (!lead) continue;
    const closer = opp.closer || lead.closer || "";
    const setter = lead.setter || "";
    const startISO = opp.demoAt;
    const endISO = new Date(new Date(opp.demoAt).getTime() + 45 * 60_000).toISOString();
    const kind = bookingKindForOpp(opp);
    const edge = edgeForOpp(opp);
    events.push({
      id: id(),
      title: bookingTitle(lead.name, setter, closer),
      type: kind,
      edge,
      startISO,
      endISO,
      leadId: lead.id,
      leadName: lead.name,
      closer,
      setter,
      oppId: opp.id,
      oppStatus: opp.status,
      confirmed: setIsConfirmed(opp),
      bookedVia: opp.bookedVia,
    });
  }

  return events;
}

/** A call someone typed into a closer's Google Calendar (server/googleCalls.ts). */
export interface GoogleCall {
  id: string;
  closer: string;
  leadName: string;
  leadId?: string;
  startISO: string;
  endISO: string;
}

/**
 * The CRM's events plus the Google Calendar calls it doesn't have. A call is
 * left out when that closer already has a live booking at that time; a
 * cancelled one doesn't hide the call that replaced it.
 */
export function withGoogleCalls(events: CalEvent[], calls: readonly GoogleCall[]): CalEvent[] {
  const live = events.filter((ev) => ev.oppId && ev.oppStatus !== "Cancelled" && ev.oppStatus !== "Rescheduled");
  const inCrm = (call: GoogleCall) =>
    live.some(
      (ev) =>
        ev.closer === call.closer &&
        Math.abs(Date.parse(ev.startISO) - Date.parse(call.startISO)) < 60_000 &&
        !(call.leadId && call.leadId !== ev.leadId),
    );
  const extra = calls.filter((c) => !inCrm(c)).map(
    (c): CalEvent => ({
      id: `google-${c.id}`,
      title: bookingTitle(c.leadName, "", c.closer),
      type: "booking-triaged",
      edge: "edge-confirmed",
      startISO: c.startISO,
      endISO: c.endISO,
      leadId: c.leadId,
      leadName: c.leadName,
      closer: c.closer,
      fromGoogle: true,
    }),
  );
  return extra.length ? [...events, ...extra] : events;
}

export interface LaidOutEvent {
  event: CalEvent;
  topPct: number;
  heightPct: number;
  leftPct: number;
  widthPct: number;
}

export function layoutDay(events: CalEvent[]): LaidOutEvent[] {
  const totalMinutes = hoursInView() * 60;
  const visible = events.filter((ev) => {
    const startMin = eventMinutesFromStart(ev.startISO);
    const durMin = eventDurationMinutes(ev);
    const endMin = startMin + durMin;
    return endMin > 0 && startMin < totalMinutes;
  });
  const sorted = [...visible].sort(
    (a, b) => new Date(a.startISO).getTime() - new Date(b.startISO).getTime(),
  );
  interface Node extends LaidOutEvent {
    startMs: number;
    endMs: number;
    col: number;
  }
  const nodes: Node[] = [];
  for (const ev of sorted) {
    const startMs = new Date(ev.startISO).getTime();
    const endMs = new Date(ev.endISO).getTime();
    const rawStart = eventMinutesFromStart(ev.startISO);
    const rawEnd = rawStart + eventDurationMinutes(ev);
    const startMin = Math.max(0, rawStart);
    const endMin = Math.min(totalMinutes, rawEnd);
    const topPct = (startMin / totalMinutes) * 100;
    const heightPct = Math.max(1.6, ((endMin - startMin) / totalMinutes) * 100);
    nodes.push({
      event: ev,
      topPct,
      heightPct,
      leftPct: 0,
      widthPct: 100,
      startMs,
      endMs,
      col: 0,
    });
  }

  const clusters: Node[][] = [];
  let current: Node[] = [];
  let clusterEnd = 0;
  for (const node of nodes) {
    if (current.length === 0 || node.startMs >= clusterEnd) {
      if (current.length) clusters.push(current);
      current = [node];
      clusterEnd = node.endMs;
    } else {
      current.push(node);
      clusterEnd = Math.max(clusterEnd, node.endMs);
    }
  }
  if (current.length) clusters.push(current);

  for (const cluster of clusters) {
    const colEnds: number[] = [];
    for (const node of cluster) {
      let placed = false;
      for (let c = 0; c < colEnds.length; c++) {
        if (node.startMs >= colEnds[c]!) {
          node.col = c;
          colEnds[c] = node.endMs;
          placed = true;
          break;
        }
      }
      if (!placed) {
        node.col = colEnds.length;
        colEnds.push(node.endMs);
      }
    }
    const cols = colEnds.length;
    for (const node of cluster) {
      node.leftPct = (node.col / cols) * 100;
      node.widthPct = 100 / cols;
    }
  }

  return nodes.map(({ event, topPct, heightPct, leftPct, widthPct }) => ({
    event,
    topPct,
    heightPct,
    leftPct,
    widthPct,
  }));
}

/** Civil dates are held as UTC midnight, so format in UTC: the viewer's own zone shows the day before anywhere west of it. */
export function etDayLabel(civil: { y: number; m: number; d: number }): string {
  const date = new Date(Date.UTC(civil.y, civil.m - 1, civil.d));
  return new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(date);
}

export function etWeekRangeLabel(start: { y: number; m: number; d: number }, end: { y: number; m: number; d: number }): string {
  const s = new Date(Date.UTC(start.y, start.m - 1, start.d));
  const e = new Date(Date.UTC(end.y, end.m - 1, end.d));
  const fmt = (d: Date, withYear: boolean) =>
    new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC", ...(withYear ? { year: "numeric" } : {}) }).format(d);
  return `${fmt(s, false)} – ${fmt(e, true)}`;
}

export function nowOffsetPct(now: Date): number {
  const p = partsET(now);
  const mins = (p.hour - DAY_START_HOUR) * 60 + p.minute;
  return (mins / (hoursInView() * 60)) * 100;
}

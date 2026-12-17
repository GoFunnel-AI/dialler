import type { CrmState, OppStatus } from "../types";
import { CLOSERS, CURRENT_USER, SETTERS } from "../data/seed";
import { partsET, shiftCivil, weekdayIndex, zonedETISO } from "./format";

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

// 17 Dec colour review: pumped booking fills by ~4pp so each family is
// instantly distinguishable on a glance — Raff wanted "the colours to pop".
// Block fill nudged up and its edge darkened so the hatched blocks don't
// disappear against the glass-pane background.
export const EVENT_KINDS: Record<EventType, EventKindMeta> = {
  "booking-triaged": { label: "Triaged", family: "booking", fill: "rgba(255, 204, 0, 0.34)", text: "#fff4b8" },
  "booking-outbound": { label: "Outbound", family: "booking", fill: "rgba(255, 149, 0, 0.34)", text: "#ffd49a" },
  "booking-direct": { label: "Direct", family: "booking", fill: "rgba(10, 132, 255, 0.34)", text: "#9ec5ff" },
  "booking-closed": { label: "Closed out", family: "booking", fill: "rgba(142, 142, 147, 0.22)", text: "#e5e7eb" },
  huddle: { label: "Team Meeting", family: "meeting", fill: "rgba(191, 90, 242, 0.3)", text: "#eadaff" },
  training: { label: "Team Meeting", family: "meeting", fill: "rgba(191, 90, 242, 0.3)", text: "#eadaff" },
  pipeline: { label: "Team Meeting", family: "meeting", fill: "rgba(191, 90, 242, 0.3)", text: "#eadaff" },
  block: { label: "Block", family: "block", fill: "rgba(142, 142, 147, 0.18)", text: "rgba(235, 235, 245, 0.72)" },
};

/** Legend groupings for the top legend bar. */
export const EDGE_LEGEND: { id: EdgeKind; label: string }[] = [
  { id: "edge-confirmed", label: "Confirmed" },
  { id: "edge-unconfirmed", label: "Unconfirmed" },
];

export const FILL_LEGEND: { id: EventType; label: string }[] = [
  { id: "booking-triaged", label: "Triaged" },
  { id: "booking-outbound", label: "Outbound" },
  { id: "booking-direct", label: "Direct" },
  { id: "huddle", label: "Team Meeting" },
  { id: "block", label: "Block" },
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
  bookedVia?: "setter" | "direct" | "calendly" | "outbound" | "dmSetter";
  example?: boolean;
  /** For team meetings: attendee group so views can filter. */
  attendees?: "all" | "setters" | "closers";
}

export const ALL_REPS = [CURRENT_USER, ...CLOSERS, ...SETTERS];

export function isCloser(name: string): boolean {
  return (CLOSERS as readonly string[]).includes(name);
}

export function isSetter(name: string): boolean {
  return (SETTERS as readonly string[]).includes(name);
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

function dowOf(target: { y: number; m: number; d: number }): number {
  return weekdayIndex(target.y, target.m, target.d);
}

function bookingKindForOpp(opp: { status: OppStatus; bookedVia?: string }): BookingKind {
  if (opp.status === "No Show" || opp.status === "Demo Completed" || opp.status === "Cancelled" || opp.status === "Rescheduled") {
    return "booking-closed";
  }
  if (opp.bookedVia === "outbound") return "booking-outbound";
  if (opp.bookedVia === "direct" || opp.bookedVia === "calendly") return "booking-direct";
  return "booking-triaged"; // setter-triaged by default
}

function edgeForOpp(opp: { status: OppStatus; confirmed?: boolean }): EdgeKind {
  if (opp.status === "No Show" || opp.status === "Demo Completed" || opp.status === "Cancelled" || opp.status === "Rescheduled") {
    return "edge-closed";
  }
  return opp.confirmed === false ? "edge-unconfirmed" : "edge-confirmed";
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
 * Build every calendar event for -1 to +2 weeks around today:
 *   - Bookings (one per opp)
 *   - Team meetings (one per meeting, with attendee group)
 *   - Personal blocks for every rep (recurring daily: Power Dial AM, Lunch, Admin PM, one weekly 1-1,
 *     one Learning/Out slot). Labels are suppressed to "Block".
 */
export function buildCalendarEvents(state: CrmState, now: Date): CalEvent[] {
  const events: CalEvent[] = [];
  const weekStart = startOfWeekET(now);
  const weeks = [
    daysOfWeek(shiftCivil(weekStart.y, weekStart.m, weekStart.d, -7)),
    daysOfWeek(weekStart),
    daysOfWeek(shiftCivil(weekStart.y, weekStart.m, weekStart.d, 7)),
    daysOfWeek(shiftCivil(weekStart.y, weekStart.m, weekStart.d, 14)),
  ].flat();

  let nId = 1;
  const id = () => `cal-${nId++}`;

  const demoLikeStatuses = new Set<OppStatus>([
    "Demo Booked",
    "Demo Completed",
    "No Show",
    "Cancelled",
    "Rescheduled",
  ]);

  // Bookings
  for (const opp of state.opportunities) {
    if (!demoLikeStatuses.has(opp.status)) continue;
    if (!opp.demoAt) continue;
    const lead = state.leads.find((l) => l.id === opp.leadId);
    if (!lead) continue;
    const closer = lead.closer || lead.owner || "";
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
      confirmed: opp.confirmed,
      bookedVia: opp.bookedVia,
      example: true,
    });
  }

  // Team meetings
  const pushMeeting = (
    day: { y: number; m: number; d: number },
    type: MeetingKind,
    startH: number,
    startM: number,
    endH: number,
    endM: number,
    title: string,
    attendees: "all" | "setters" | "closers",
  ) => {
    events.push({
      id: id(),
      title,
      type,
      edge: "edge-meeting",
      startISO: zonedETISO(day.y, day.m, day.d, startH, startM),
      endISO: zonedETISO(day.y, day.m, day.d, endH, endM),
      attendees,
      example: true,
    });
  };

  for (const day of weeks) {
    const dow = dowOf(day);
    if (dow === 0 || dow === 6) continue;
    if (dow === 1 || dow === 3) pushMeeting(day, "huddle", 9, 0, 9, 30, "Team Huddle", "all");
    if (dow === 2) pushMeeting(day, "pipeline", 10, 0, 10, 30, "Pipeline Review", "closers");
    if (dow === 3) pushMeeting(day, "training", 13, 30, 14, 0, "Setter Training", "setters");
  }

  // Personal blocks — per rep per weekday. Labels are intentionally "Block".
  const pushBlock = (
    rep: string,
    day: { y: number; m: number; d: number },
    startH: number,
    startM: number,
    endH: number,
    endM: number,
  ) => {
    events.push({
      id: id(),
      rep,
      title: "Block",
      type: "block",
      edge: "edge-block",
      startISO: zonedETISO(day.y, day.m, day.d, startH, startM),
      endISO: zonedETISO(day.y, day.m, day.d, endH, endM),
      example: true,
    });
  };

  const personalReps = [CURRENT_USER, ...CLOSERS, ...SETTERS];
  for (const day of weeks) {
    const dow = dowOf(day);
    if (dow === 0 || dow === 6) continue;
    personalReps.forEach((rep, idx) => {
      // AM power dial (varied start per rep)
      const amStart = 7 + (idx % 2);
      pushBlock(rep, day, amStart, 0, amStart + 1, 30);
      // Lunch slot
      const lunchStart = 12 + (idx % 2);
      pushBlock(rep, day, lunchStart, 0, lunchStart, 45);
      // PM admin / learning
      const pmStart = 15 + ((idx + dow) % 3);
      pushBlock(rep, day, pmStart, 30, pmStart + 1, 0);
    });
    // One-on-one every Thursday for closers/setters at 4-4:30
    if (dow === 4) {
      [...CLOSERS, ...SETTERS].forEach((rep) => pushBlock(rep, day, 16, 0, 16, 30));
    }
    // End-of-day wrap for everyone Mon/Wed/Fri
    if (dow === 1 || dow === 3 || dow === 5) {
      personalReps.forEach((rep) => pushBlock(rep, day, 18, 30, 19, 0));
    }
  }

  return events;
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

export function etDayLabel(civil: { y: number; m: number; d: number }): string {
  const date = new Date(Date.UTC(civil.y, civil.m - 1, civil.d));
  return new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short" }).format(date);
}

export function etWeekRangeLabel(start: { y: number; m: number; d: number }, end: { y: number; m: number; d: number }): string {
  const s = new Date(Date.UTC(start.y, start.m - 1, start.d));
  const e = new Date(Date.UTC(end.y, end.m - 1, end.d));
  const fmt = (d: Date, withYear: boolean) =>
    new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", ...(withYear ? { year: "numeric" } : {}) }).format(d);
  return `${fmt(s, false)} – ${fmt(e, true)}`;
}

export function nowOffsetPct(now: Date): number {
  const p = partsET(now);
  const mins = (p.hour - DAY_START_HOUR) * 60 + p.minute;
  return (mins / (hoursInView() * 60)) * 100;
}

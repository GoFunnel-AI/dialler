import type { CrmState, OppStatus } from "../types";
import { CLOSERS, CURRENT_USER, SETTERS } from "../data/seed";
import { partsET, shiftCivil, weekdayIndex, zonedETISO } from "./format";

/**
 * Calendar only shows:
 *   - Lead bookings (strategy sessions / demos) rendered in RED (unconfirmed) or GREEN (confirmed).
 *     Completed and no-show bookings stay as muted neutral so historic context sticks around.
 *   - Team meetings everyone attends (Team Huddle, Pipeline Review, Setter Training) in neutral blue/grey.
 *
 * Personal blocks (Power Dial, Speed To Lead, Callback, Lunch, Admin, 1-1, Learning/Out) are no longer rendered.
 */
export type BookingKind = "booking-unconfirmed" | "booking-confirmed" | "booking-completed" | "booking-noshow" | "booking-other";
export type MeetingKind = "huddle" | "training" | "pipeline";
export type EventType = BookingKind | MeetingKind;

export interface EventKindMeta {
  label: string;
  color: string;
  accent: string;
  text: string;
}

export const EVENT_KINDS: Record<EventType, EventKindMeta> = {
  "booking-unconfirmed": { label: "Unconfirmed", color: "rgba(255, 69, 58, 0.26)", accent: "#ff453a", text: "#fecaca" },
  "booking-confirmed": { label: "Confirmed", color: "rgba(48, 209, 88, 0.28)", accent: "#30d158", text: "#bbf7d0" },
  "booking-completed": { label: "Completed", color: "rgba(142,142,147,0.26)", accent: "#8e8e93", text: "#e5e7eb" },
  "booking-noshow": { label: "No Show", color: "rgba(142,142,147,0.26)", accent: "#8e8e93", text: "#e5e7eb" },
  "booking-other": { label: "Rescheduled", color: "rgba(142,142,147,0.26)", accent: "#8e8e93", text: "#e5e7eb" },
  huddle: { label: "Team Meeting", color: "rgba(100,210,255,0.16)", accent: "#64d2ff", text: "#bae6fd" },
  training: { label: "Team Meeting", color: "rgba(100,210,255,0.16)", accent: "#64d2ff", text: "#bae6fd" },
  pipeline: { label: "Team Meeting", color: "rgba(100,210,255,0.16)", accent: "#64d2ff", text: "#bae6fd" },
};

export const LEGEND_KINDS: EventType[] = ["booking-confirmed", "booking-unconfirmed", "huddle"];

export interface CalEvent {
  id: string;
  title: string;
  type: EventType;
  startISO: string;
  endISO: string;
  leadId?: string;
  leadName?: string;
  closer?: string;
  setter?: string;
  oppId?: string;
  oppStatus?: OppStatus;
  confirmed?: boolean;
  bookedVia?: "setter" | "direct" | "calendly";
  example?: boolean;
  /** Team meetings: which group attends (used to filter by view). */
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

/** Monday-first week start for a given date. */
export function startOfWeekET(now: Date): { y: number; m: number; d: number } {
  const p = partsET(now);
  const dow = weekdayIndex(p.y, p.m, p.d); // 0=Sun..6=Sat
  const mondayOffset = dow === 0 ? -6 : 1 - dow; // Mon = -(dow-1), Sun = -6
  return shiftCivil(p.y, p.m, p.d, mondayOffset);
}

/** Seven consecutive days starting at `start` (Mon-first). */
export function daysOfWeek(start: { y: number; m: number; d: number }): { y: number; m: number; d: number }[] {
  return Array.from({ length: 7 }, (_, i) => shiftCivil(start.y, start.m, start.d, i));
}

function dowOf(target: { y: number; m: number; d: number }): number {
  return weekdayIndex(target.y, target.m, target.d);
}

function bookingKind(opp: { status: OppStatus; confirmed?: boolean }): BookingKind {
  if (opp.status === "No Show") return "booking-noshow";
  if (opp.status === "Demo Completed") return "booking-completed";
  if (opp.status === "Cancelled" || opp.status === "Rescheduled") return "booking-other";
  return opp.confirmed === false ? "booking-unconfirmed" : "booking-confirmed";
}

/**
 * Build every calendar event (bookings + team meetings) for the current week ± 2 weeks.
 * Bookings are stored ONCE per lead-opp, with both closer and setter attached.
 * Team meetings are stored ONCE per meeting, with an `attendees` group so views can filter.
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

  for (const opp of state.opportunities) {
    if (!demoLikeStatuses.has(opp.status)) continue;
    if (!opp.demoAt) continue;
    const lead = state.leads.find((l) => l.id === opp.leadId);
    if (!lead) continue;
    const closer = lead.closer || lead.owner || "";
    const setter = lead.setter || "";
    const startISO = opp.demoAt;
    const endISO = new Date(new Date(opp.demoAt).getTime() + 45 * 60_000).toISOString();
    const kind = bookingKind(opp);

    events.push({
      id: id(),
      title: bookingTitle(lead.name, setter, closer),
      type: kind,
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

  return events;
}

/** Block label: "Lead · Setter → Closer" when both exist; fallbacks otherwise. */
export function bookingTitle(lead: string, setter: string, closer: string): string {
  const s = setter ? setter.split(" ")[0] : "";
  const c = closer ? closer.split(" ")[0] : "";
  if (s && c) return `${lead} · ${s} → ${c}`;
  if (c) return `${lead} → ${c}`;
  if (s) return `${lead} · ${s}`;
  return lead;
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
    spans: number;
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
      spans: 1,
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
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  return `${fmt(s, false)} – ${fmt(e, true)}${sameYear ? "" : ""}`;
}

export function nowOffsetPct(now: Date): number {
  const p = partsET(now);
  const mins = (p.hour - DAY_START_HOUR) * 60 + p.minute;
  return (mins / (hoursInView() * 60)) * 100;
}

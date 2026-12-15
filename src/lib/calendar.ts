import type { CrmState, OppStatus } from "../types";
import { CLOSERS, CURRENT_USER, SETTERS } from "../data/seed";
import { atOffset, civilInET, partsET, shiftCivil, weekdayIndex, zonedETISO } from "./format";

export type EventType =
  | "strategy"
  | "demo"
  | "power-dial"
  | "speed-to-lead"
  | "callback"
  | "huddle"
  | "one-on-one"
  | "lunch"
  | "training"
  | "call-review"
  | "pipeline"
  | "admin"
  | "out";

export interface EventKindMeta {
  label: string;
  /** Flat tint used for the chip and the event block background. */
  color: string;
  /** Border/accent used on the left edge of the block. */
  accent: string;
  /** Text color inside the block. */
  text: string;
}

export const EVENT_KINDS: Record<EventType, EventKindMeta> = {
  strategy: { label: "Strategy Session", color: "rgba(10,132,255,0.28)", accent: "#0a84ff", text: "#dbeafe" },
  demo: { label: "Demo", color: "rgba(10,132,255,0.28)", accent: "#0a84ff", text: "#dbeafe" },
  "power-dial": { label: "Power Dial", color: "rgba(255,69,58,0.26)", accent: "#ff453a", text: "#fecaca" },
  "speed-to-lead": { label: "Speed To Lead", color: "rgba(255,159,10,0.26)", accent: "#ff9f0a", text: "#fed7aa" },
  callback: { label: "Callback Block", color: "rgba(191,90,242,0.26)", accent: "#bf5af2", text: "#e9d5ff" },
  huddle: { label: "Team Huddle", color: "rgba(50,215,75,0.26)", accent: "#32d74b", text: "#bbf7d0" },
  "one-on-one": { label: "1-1 with Raff", color: "rgba(100,210,255,0.24)", accent: "#64d2ff", text: "#bae6fd" },
  lunch: { label: "Lunch", color: "rgba(142,142,147,0.22)", accent: "#8e8e93", text: "#e5e7eb" },
  training: { label: "Training", color: "rgba(255,55,95,0.22)", accent: "#ff375f", text: "#fecdd3" },
  "call-review": { label: "Call Review", color: "rgba(255,214,10,0.25)", accent: "#ffd60a", text: "#fef08a" },
  pipeline: { label: "Pipeline Review", color: "rgba(48,209,88,0.22)", accent: "#30d158", text: "#bbf7d0" },
  admin: { label: "Admin", color: "rgba(99,99,102,0.26)", accent: "#636366", text: "#d1d5db" },
  out: { label: "Out / Blocked", color: "rgba(58,58,60,0.55)", accent: "#48484a", text: "#9ca3af" },
};

export interface CalEvent {
  id: string;
  rep: string;
  title: string;
  type: EventType;
  startISO: string;
  endISO: string;
  leadId?: string;
  oppId?: string;
  oppStatus?: OppStatus;
  confirmed?: boolean;
  bookedVia?: "setter" | "direct" | "calendly";
  /** This event ships as example data. */
  example?: boolean;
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
  return shiftCivil(p.y, p.m, p.d, -dow);
}

export function daysOfWeek(start: { y: number; m: number; d: number }): { y: number; m: number; d: number }[] {
  return Array.from({ length: 7 }, (_, i) => shiftCivil(start.y, start.m, start.d, i));
}

function dowOf(target: { y: number; m: number; d: number }): number {
  return weekdayIndex(target.y, target.m, target.d);
}

/** Build every calendar event for the given week + today, deterministic from seed. */
export function buildCalendarEvents(state: CrmState, now: Date): CalEvent[] {
  const events: CalEvent[] = [];
  const weekStart = startOfWeekET(now);
  const week = daysOfWeek(weekStart);

  let nId = 1;
  const id = () => `cal-${nId++}`;

  const push = (
    rep: string,
    type: EventType,
    day: { y: number; m: number; d: number },
    startHour: number,
    startMin: number,
    endHour: number,
    endMin: number,
    title?: string,
    extra?: Partial<CalEvent>,
  ) => {
    const startISO = zonedETISO(day.y, day.m, day.d, startHour, startMin);
    const endISO = zonedETISO(day.y, day.m, day.d, endHour, endMin);
    events.push({
      id: id(),
      rep,
      title: title ?? EVENT_KINDS[type].label,
      type,
      startISO,
      endISO,
      example: true,
      ...extra,
    });
  };

  // -------- Opportunity-backed Strategy Sessions / demos --------
  const demoLikeStatuses = new Set<OppStatus>(["Demo Booked", "Demo Completed", "No Show", "Cancelled", "Rescheduled"]);
  for (const opp of state.opportunities) {
    if (!demoLikeStatuses.has(opp.status)) continue;
    if (!opp.demoAt) continue;
    const demo = new Date(opp.demoAt);
    const lead = state.leads.find((l) => l.id === opp.leadId);
    if (!lead) continue;
    const rep = lead.closer || lead.owner;
    const startISO = demo.toISOString();
    const endISO = new Date(demo.getTime() + 45 * 60_000).toISOString();
    events.push({
      id: id(),
      rep,
      title: `${lead.name} — Strategy Session`,
      type: "strategy",
      startISO,
      endISO,
      leadId: lead.id,
      oppId: opp.id,
      oppStatus: opp.status,
      confirmed: opp.confirmed,
      bookedVia: opp.bookedVia,
      example: true,
    });
  }

  // -------- Recurring weekly blocks per rep (Mon-Fri) --------
  for (const day of week) {
    const dow = dowOf(day); // 0 Sun ... 6 Sat
    if (dow === 0 || dow === 6) continue; // weekdays only

    // Everyone: Lunch
    for (const rep of ALL_REPS) push(rep, "lunch", day, 12, 30, 13, 30);

    // Everyone: Team Huddle on Monday & Wednesday 9:00-9:30
    if (dow === 1 || dow === 3) {
      for (const rep of ALL_REPS) push(rep, "huddle", day, 9, 0, 9, 30, "Team Huddle");
    }

    // Everyone: Admin wrap-up block Monday 5-6pm
    if (dow === 1) {
      for (const rep of ALL_REPS) push(rep, "admin", day, 17, 0, 18, 0, "Admin · wrap-up");
    }
  }

  // -------- Setters: Power Dials, Speed To Lead, Callbacks, Training --------
  SETTERS.forEach((setter, sIdx) => {
    for (const day of week) {
      const dow = dowOf(day);
      if (dow === 0 || dow === 6) continue;
      // Speed To Lead block early morning (staggered by setter)
      push(setter, "speed-to-lead", day, 8, 0, 9, 0);
      // Morning Power Dial block
      push(setter, "power-dial", day, 10, 0, 12, 0);
      // Afternoon Power Dial block
      push(setter, "power-dial", day, 14, 0, 16, 0, "Power Dial · Whakamole");
      // Callback block end of day
      push(setter, "callback", day, 16, 0, 17, 0);
      // Setter Training: Tuesday OR Thursday depending on setter
      if ((sIdx % 2 === 0 && dow === 2) || (sIdx % 2 === 1 && dow === 4)) {
        push(setter, "training", day, 13, 30, 14, 0, "Setter Training");
      }
    }
  });

  // -------- Closers: Pipeline Review, Call Review --------
  CLOSERS.forEach((closer, cIdx) => {
    for (const day of week) {
      const dow = dowOf(day);
      if (dow === 0 || dow === 6) continue;
      // Pipeline review Tuesday morning
      if (dow === 2) push(closer, "pipeline", day, 10, 0, 10, 30, "Pipeline Review");
      // Call review Thursday afternoon
      if (dow === 4) push(closer, "call-review", day, 15, 0, 16, 0, "Call Review Block");
      // 1-1 with Raff rotating day
      const oneOnOneDow = [1, 2, 3, 4, 5][cIdx % 5]!;
      if (dow === oneOnOneDow) {
        push(closer, "one-on-one", day, 13, 30, 14, 0, "1-1 with Raff");
        push(CURRENT_USER, "one-on-one", day, 13, 30, 14, 0, `1-1 with ${closer}`);
      }
    }
  });

  // -------- Raff's own additions --------
  for (const day of week) {
    const dow = dowOf(day);
    if (dow === 0 || dow === 6) continue;
    // Internal sales team sync Monday 11am
    if (dow === 1) push(CURRENT_USER, "pipeline", day, 11, 0, 12, 0, "L&S Internal Sales Team");
    // Coaching block Friday afternoon
    if (dow === 5) push(CURRENT_USER, "training", day, 13, 30, 14, 30, "Coaching · 1-1s");
    // Out/blocked example Wednesday morning
    if (dow === 3) push(CURRENT_USER, "out", day, 7, 30, 8, 30, "Gym / deep work");
  }

  // Add a "Learning [Fixed]" out block for every setter early morning (mirrors reference calendar)
  for (const day of week) {
    const dow = dowOf(day);
    if (dow === 0 || dow === 6) continue;
    for (const s of SETTERS) push(s, "out", day, 7, 0, 7, 45, "Learning [Fixed]");
  }

  return events;
}

/** Pack overlapping events into columns within a single-person day so they render side-by-side like Google Calendar. */
export interface LaidOutEvent {
  event: CalEvent;
  topPct: number;
  heightPct: number;
  leftPct: number;
  widthPct: number;
}

export function layoutDay(events: CalEvent[]): LaidOutEvent[] {
  const totalMinutes = hoursInView() * 60;
  // Clip events to the visible [DAY_START_HOUR, DAY_END_HOUR] window so stray early/late demos don't
  // stack at the top of the grid.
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

  // Group overlapping clusters.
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
    // Assign each node to the earliest column where it fits.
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
  const iso = atOffset(new Date(), 0, 0, 0);
  void iso;
  const date = new Date(Date.UTC(civil.y, civil.m - 1, civil.d));
  return new Intl.DateTimeFormat("en-US", { weekday: "short", day: "numeric", month: "short" }).format(date);
}

export function etTodayCivil(now = new Date()): { y: number; m: number; d: number } {
  return civilInET(now);
}

export function nowOffsetPct(now: Date): number {
  const p = partsET(now);
  const mins = (p.hour - DAY_START_HOUR) * 60 + p.minute;
  return (mins / (hoursInView() * 60)) * 100;
}

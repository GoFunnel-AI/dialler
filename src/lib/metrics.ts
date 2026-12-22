/**
 * The CRM's own numbers for Reports and the top bar, all from saved records
 * (sets, leads, activity). The dialer's numbers (dials, pickups,
 * conversations, logged-in hours) come from ./dialerReport.ts instead. No
 * network here, so it can be unit tested.
 */
import { civilInET, formatRangeLabel, partsET, shiftCivil, weekdayIndex, zonedETISO } from "./format";
import { withNames } from "./team";
import type { CrmState, Lead, Opportunity } from "../types";

export type RangeKey = "today" | "wtd" | "mtd";

/** Targets for one setter for one working day (rates are not scaled). */
export const SETTER_TARGET = {
  dials: 10,
  connects: 3,
  pickupPct: 30,
  convos: 2,
  sets: 1,
  setRatePct: 25,
  showRatePct: 55,
  speedMin: 15,
  talkSec: 18 * 60,
  dialsPerHour: 45,
  pickupsPerHour: 13,
  bookingsPerHour: 1,
};

export type RateKey = "dialsPerHour" | "pickupsPerHour" | "bookingsPerHour";

export interface RateMeta {
  key: RateKey;
  label: string;
  short: string;
  target: number;
  hint: string;
}

export const RATE_METRICS: Record<RateKey, RateMeta> = {
  dialsPerHour: {
    key: "dialsPerHour",
    label: "Dials Per Hour",
    short: "Dials/hr",
    target: SETTER_TARGET.dialsPerHour,
    hint: "Agents' dials ÷ their logged-in hours, from the dialer.",
  },
  pickupsPerHour: {
    key: "pickupsPerHour",
    label: "Pickups Per Hour",
    short: "Pickups/hr",
    target: SETTER_TARGET.pickupsPerHour,
    hint: "Answered calls divided by hours actively dialing.",
  },
  bookingsPerHour: {
    key: "bookingsPerHour",
    label: "Bookings Per Hour",
    short: "Bookings/hr",
    target: SETTER_TARGET.bookingsPerHour,
    hint: "Sets booked in the CRM ÷ the agents' logged-in hours from the dialer.",
  },
};

/**
 * The range in US Eastern: today, this week (from Monday, like the dialer's
 * and the calendar's weeks) or this month, up to the end of today.
 */
export function rangeBounds(key: RangeKey, now: Date): { start: Date; end: Date; label: string } {
  const today = civilInET(now, 0);
  const startToday = new Date(zonedETISO(today.y, today.m, today.d, 0, 0));
  const next = shiftCivil(today.y, today.m, today.d, 1);
  const end = new Date(zonedETISO(next.y, next.m, next.d, 0, 0));
  if (key === "today") return { start: startToday, end, label: formatRangeLabel(startToday, end) };
  if (key === "wtd") {
    const sinceMonday = (weekdayIndex(today.y, today.m, today.d) + 6) % 7;
    const startC = shiftCivil(today.y, today.m, today.d, -sinceMonday);
    const start = new Date(zonedETISO(startC.y, startC.m, startC.d, 0, 0));
    return { start, end, label: formatRangeLabel(start, end) };
  }
  const start = new Date(zonedETISO(today.y, today.m, 1, 0, 0));
  return { start, end, label: formatRangeLabel(start, end) };
}

/**
 * How many days of targets the range holds: the weekdays (Mon–Fri) from its
 * start up to today, plus today when today is a weekend day.
 */
export function targetDays(key: RangeKey, now: Date): number {
  const today = civilInET(now, 0);
  const { start } = rangeBounds(key, now);
  let days = 0;
  for (let back = 0; back < 40; back++) {
    const c = shiftCivil(today.y, today.m, today.d, -back);
    if (new Date(zonedETISO(c.y, c.m, c.d, 12, 0)).getTime() < start.getTime()) break;
    const wd = weekdayIndex(c.y, c.m, c.d);
    if (back === 0 || (wd !== 0 && wd !== 6)) days += 1;
  }
  return days;
}

/** Targets for `days` working days of `setters` people (rates stay as they are). */
export function scaledTarget(days: number, setters: number) {
  const scale = days * setters;
  return {
    dials: SETTER_TARGET.dials * scale,
    connects: SETTER_TARGET.connects * scale,
    pickupPct: SETTER_TARGET.pickupPct,
    convos: SETTER_TARGET.convos * scale,
    sets: SETTER_TARGET.sets * scale,
    setRatePct: SETTER_TARGET.setRatePct,
    showRatePct: SETTER_TARGET.showRatePct,
    speedMin: SETTER_TARGET.speedMin,
    talkSec: SETTER_TARGET.talkSec * scale,
    dialsPerHour: SETTER_TARGET.dialsPerHour,
    pickupsPerHour: SETTER_TARGET.pickupsPerHour,
    bookingsPerHour: SETTER_TARGET.bookingsPerHour,
  };
}

/** Less logged-in time than this gives no hourly rate (1 set in 4 seconds would read 900 an hour). */
export const MIN_RATE_SECS = 15 * 60;

/**
 * Sets per logged-in hour, or why there is none. `loggedInSecs` null means
 * the dialer recorded no logged-in time.
 */
export function setsPerHour(sets: number, loggedInSecs: number | null): { value: number | null; why: string | null } {
  if (loggedInSecs == null) return { value: null, why: "Nothing recorded" };
  if (loggedInSecs <= 0) return { value: null, why: "No logged-in time in this range" };
  if (loggedInSecs < MIN_RATE_SECS) {
    return { value: null, why: `Under ${MIN_RATE_SECS / 60} min logged in: too little time for an hourly rate` };
  }
  return { value: sets / (loggedInSecs / 3600), why: null };
}

function inRange(iso: string | undefined, start: Date, end: Date): boolean {
  const t = iso ? new Date(iso).getTime() : NaN;
  return Number.isFinite(t) && t >= start.getTime() && t < end.getTime();
}

const SHOWED = new Set<Opportunity["status"]>(["Demo Completed", "Won"]);
const MISSED = new Set<Opportunity["status"]>(["No Show", "Cancelled"]);

/** A new lead who opted in (a resource or a webinar). */
export function isOptIn(lead: Lead): boolean {
  return lead.leadMagnet === true || lead.isWebinar === true;
}

/** One person's (or the team's) CRM numbers in a range. A set belongs to its lead's setter. */
export interface CrmStats {
  /** The person, or "Team". */
  name: string;
  /** Sets booked in the range (by when they were booked). */
  sets: number;
  /** Calls held in the range (Demo Completed or Won). */
  shows: number;
  /** Calls due in the range that were held, no-shows or cancelled. */
  demosDue: number;
  /** shows ÷ demosDue, as a percentage; null when no call was due. */
  showRatePct: number | null;
  /** Median minutes from a new lead to its first outbound call (leads that came in during the range). */
  speedMin: number | null;
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

/** Each lead's setter, and each lead's first outbound call. */
function index(state: CrmState) {
  const setterOf = new Map(state.leads.map((l) => [l.id, l.setter ?? ""]));
  const firstCall = new Map<string, number>();
  for (const a of state.activities) {
    if (a.kind !== "call" || a.direction === "inbound") continue;
    const t = new Date(a.at).getTime();
    if (!Number.isFinite(t)) continue;
    const prev = firstCall.get(a.leadId);
    if (prev === undefined || t < prev) firstCall.set(a.leadId, t);
  }
  return { setterOf, firstCall };
}

type Index = ReturnType<typeof index>;

function statsWith(state: CrmState, idx: Index, name: string | null, start: Date, end: Date): CrmStats {
  const mine = (leadId: string) => name == null || idx.setterOf.get(leadId) === name;
  let sets = 0;
  let shows = 0;
  let missed = 0;
  for (const opp of state.opportunities) {
    if (!mine(opp.leadId)) continue;
    if (inRange(opp.setAt, start, end)) sets += 1;
    if (inRange(opp.demoAt, start, end)) {
      if (SHOWED.has(opp.status)) shows += 1;
      else if (MISSED.has(opp.status)) missed += 1;
    }
  }
  const speeds: number[] = [];
  for (const lead of state.leads) {
    if (name != null && lead.setter !== name) continue;
    if (!inRange(lead.createdAt, start, end)) continue;
    const first = idx.firstCall.get(lead.id);
    const mins = first === undefined ? NaN : (first - new Date(lead.createdAt).getTime()) / 60_000;
    if (mins >= 0 && mins <= 180) speeds.push(mins);
  }
  const demosDue = shows + missed;
  return {
    name: name ?? "Team",
    sets,
    shows,
    demosDue,
    showRatePct: demosDue ? (shows / demosDue) * 100 : null,
    speedMin: median(speeds),
  };
}

/** One person's CRM numbers in a range. */
export function crmStats(state: CrmState, name: string, key: RangeKey, now = new Date()): CrmStats {
  const { start, end } = rangeBounds(key, now);
  return statsWith(state, index(state), name, start, end);
}

/** Hours on the heatmap: 8a to 7p (a cell's index is the hour − 8). */
export const HEAT_FIRST_HOUR = 8;
export const HEAT_HOURS = 12;

/** CRM numbers by weekday (0 = Sun … 6 = Sat) and hour (8a … 7p), US Eastern. */
export interface CrmHeatmap {
  /** Sets booked, by when they were booked. */
  bookings: number[][];
  /** New opt-in leads, by when they came in. */
  optIns: number[][];
  /** Show rate (0–100) of the calls due in that hour; null when none was due. */
  showRate: (number | null)[][];
  /** What fell outside 8a–7p, so isn't in a cell. */
  outside: { bookings: number; optIns: number; demosDue: number };
}

const grid = <T>(fill: T): T[][] => Array.from({ length: 7 }, () => Array<T>(HEAT_HOURS).fill(fill));

/** The weekday + hour cell for a time, or null when it falls outside 8a–7p. */
function cellOf(iso: string): { day: number; hour: number } | null {
  const p = partsET(new Date(iso));
  const hour = p.hour - HEAT_FIRST_HOUR;
  if (hour < 0 || hour >= HEAT_HOURS) return null;
  return { day: weekdayIndex(p.y, p.m, p.d), hour };
}

function heatmapWith(state: CrmState, idx: Index, name: string | null, start: Date, end: Date): CrmHeatmap {
  const mine = (leadId: string) => name == null || idx.setterOf.get(leadId) === name;
  const bookings = grid(0);
  const optIns = grid(0);
  const shows = grid(0);
  const due = grid(0);
  const outside = { bookings: 0, optIns: 0, demosDue: 0 };
  for (const opp of state.opportunities) {
    if (!mine(opp.leadId)) continue;
    if (inRange(opp.setAt, start, end)) {
      const c = cellOf(opp.setAt);
      if (c) bookings[c.day]![c.hour]! += 1;
      else outside.bookings += 1;
    }
    const held = SHOWED.has(opp.status);
    if ((held || MISSED.has(opp.status)) && inRange(opp.demoAt, start, end)) {
      const c = cellOf(opp.demoAt);
      if (!c) outside.demosDue += 1;
      else {
        due[c.day]![c.hour]! += 1;
        if (held) shows[c.day]![c.hour]! += 1;
      }
    }
  }
  for (const lead of state.leads) {
    if (name != null && lead.setter !== name) continue;
    if (!isOptIn(lead) || !inRange(lead.createdAt, start, end)) continue;
    const c = cellOf(lead.createdAt);
    if (c) optIns[c.day]![c.hour]! += 1;
    else outside.optIns += 1;
  }
  const showRate = due.map((row, d) => row.map((n, h) => (n ? Math.round((shows[d]![h]! / n) * 100) : null)));
  return { bookings, optIns, showRate, outside };
}

export const ALL_SETTERS = "All Setters";

export interface Dashboard {
  label: string;
  /** Days of targets in the range (see targetDays). */
  days: number;
  team: CrmStats;
  /** The team's setters, plus anyone else whose leads have sets, calls due or new leads in the range. */
  people: CrmStats[];
  /** Keyed by ALL_SETTERS or a person's name (each of `people`). */
  heatmaps: Record<string, CrmHeatmap>;
}

export function buildDashboard(state: CrmState, key: RangeKey, setters: readonly string[], now = new Date()): Dashboard {
  const range = rangeBounds(key, now);
  const idx = index(state);
  const onRecords: string[] = [];
  for (const opp of state.opportunities) {
    if (inRange(opp.setAt, range.start, range.end) || inRange(opp.demoAt, range.start, range.end)) {
      onRecords.push(idx.setterOf.get(opp.leadId) ?? "");
    }
  }
  for (const lead of state.leads) if (inRange(lead.createdAt, range.start, range.end)) onRecords.push(lead.setter ?? "");
  const names = withNames(setters, onRecords);
  const heatmaps: Record<string, CrmHeatmap> = {
    [ALL_SETTERS]: heatmapWith(state, idx, null, range.start, range.end),
  };
  for (const name of names) heatmaps[name] = heatmapWith(state, idx, name, range.start, range.end);
  return {
    label: range.label,
    days: targetDays(key, now),
    team: statsWith(state, idx, null, range.start, range.end),
    people: names.map((name) => statsWith(state, idx, name, range.start, range.end)),
    heatmaps,
  };
}

export function oppInPlay(opp: Opportunity): boolean {
  return opp.status !== "Won" && opp.status !== "Lost";
}

export interface TickerCounts {
  setsToday: number;
  outboundSetsToday: number;
  setsWtd: number;
  setsMtd: number;
  showedWtd: number;
  showedMtd: number;
  cashWtd: number;
  cashMtd: number;
  /** Sets booked today, per setter (the lead's setter). */
  setsTodayBySetter: Record<string, number>;
}

const OUTBOUND_VIA = new Set<Opportunity["bookedVia"]>([undefined, "setter", "outbound", "phoneSetter", "dmSetter"]);

/**
 * The top bar's numbers, all from the saved sets: a set counts on the day it
 * was booked (setAt), a show and cash on the day the call was held (demoAt).
 * Cash is the value of deals marked Won.
 */
export function tickerCounts(state: CrmState, now = new Date()): TickerCounts {
  const today = rangeBounds("today", now);
  const wtd = rangeBounds("wtd", now);
  const mtd = rangeBounds("mtd", now);
  const out: TickerCounts = {
    setsToday: 0,
    outboundSetsToday: 0,
    setsWtd: 0,
    setsMtd: 0,
    showedWtd: 0,
    showedMtd: 0,
    cashWtd: 0,
    cashMtd: 0,
    setsTodayBySetter: {},
  };
  const setterOf = new Map(state.leads.map((l) => [l.id, l.setter ?? ""]));
  for (const opp of state.opportunities) {
    if (inRange(opp.setAt, today.start, today.end)) {
      out.setsToday += 1;
      if (OUTBOUND_VIA.has(opp.bookedVia)) out.outboundSetsToday += 1;
      const setter = setterOf.get(opp.leadId) ?? "";
      if (setter) out.setsTodayBySetter[setter] = (out.setsTodayBySetter[setter] ?? 0) + 1;
    }
    if (inRange(opp.setAt, wtd.start, wtd.end)) out.setsWtd += 1;
    if (inRange(opp.setAt, mtd.start, mtd.end)) out.setsMtd += 1;
    const showed = SHOWED.has(opp.status);
    if (showed && inRange(opp.demoAt, wtd.start, wtd.end)) out.showedWtd += 1;
    if (showed && inRange(opp.demoAt, mtd.start, mtd.end)) out.showedMtd += 1;
    const cash = opp.status === "Won" && Number.isFinite(opp.value) ? opp.value : 0;
    if (cash && inRange(opp.demoAt, wtd.start, wtd.end)) out.cashWtd += cash;
    if (cash && inRange(opp.demoAt, mtd.start, mtd.end)) out.cashMtd += cash;
  }
  return out;
}

import { SETTERS, dayWeight } from "../data/seed";
import {
  civilInET,
  formatRangeLabel,
  partsET,
  shiftCivil,
  weekdayIndex,
  zonedETISO,
} from "./format";
import type { Activity, CrmState, Opportunity } from "../types";

export type RangeKey = "today" | "wtd" | "mtd";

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

/** A "Conversation" is a pickup that lasted at least this long (seconds). */
export const CONVO_MIN_SECONDS = 240;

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
    hint: "Outbound dials divided by hours actively dialing today.",
  },
  pickupsPerHour: {
    key: "pickupsPerHour",
    label: "Pickups Per Hour",
    short: "Pickups/hr",
    target: SETTER_TARGET.pickupsPerHour,
    hint: "Answered calls divided by hours actively dialing today.",
  },
  bookingsPerHour: {
    key: "bookingsPerHour",
    label: "Bookings Per Hour",
    short: "Bookings/hr",
    target: SETTER_TARGET.bookingsPerHour,
    hint: "Demos booked divided by hours actively dialing today.",
  },
};

export function rangeBounds(key: RangeKey, now: Date): { start: Date; end: Date; label: string } {
  const today = civilInET(now, 0);
  const startToday = new Date(zonedETISO(today.y, today.m, today.d, 0, 0));
  const next = shiftCivil(today.y, today.m, today.d, 1);
  const end = new Date(zonedETISO(next.y, next.m, next.d, 0, 0));
  if (key === "today") return { start: startToday, end, label: formatRangeLabel(startToday, end) };
  if (key === "wtd") {
    const wd = weekdayIndex(today.y, today.m, today.d);
    const startC = shiftCivil(today.y, today.m, today.d, -wd);
    const start = new Date(zonedETISO(startC.y, startC.m, startC.d, 0, 0));
    return { start, end, label: formatRangeLabel(start, end) };
  }
  const start = new Date(zonedETISO(today.y, today.m, 1, 0, 0));
  return { start, end, label: formatRangeLabel(start, end) };
}

export function weightScale(key: RangeKey, now: Date): number {
  const { start, end } = rangeBounds(key, now);
  let sum = 0;
  for (let offset = 0; offset <= 50; offset++) {
    const c = civilInET(now, offset);
    const t = new Date(zonedETISO(c.y, c.m, c.d, 12, 0)).getTime();
    if (t < start.getTime()) break;
    if (t < end.getTime()) sum += dayWeight(offset, now);
  }
  return sum || 1;
}

function inRange(iso: string, start: Date, end: Date): boolean {
  const t = new Date(iso).getTime();
  return t >= start.getTime() && t < end.getTime();
}

const setterSet = new Set<string>(SETTERS);

function isDial(activity: Activity): boolean {
  return activity.kind === "call" && activity.direction !== "inbound" && setterSet.has(activity.user);
}

function leadSetter(state: CrmState, leadId: string): string {
  return state.leads.find((l) => l.id === leadId)?.setter ?? "";
}

export interface SetterStats {
  setter: string;
  dials: number;
  connects: number;
  pickupPct: number | null;
  convos: number;
  sets: number;
  setRatePct: number | null;
  shows: number;
  demosDue: number;
  showRatePct: number | null;
  speedMin: number | null;
  talkSec: number;
  dialerHours: number;
  dialsPerHour: number | null;
  pickupsPerHour: number | null;
  bookingsPerHour: number | null;
  activeHours: number;
}

export interface WeeklyHeatmap {
  /** [weekday 0=Sun..6=Sat][hour index 0=8a..11=7p] */
  dials: number[][];
  pickups: number[][];
  bookings: number[][];
  /** Pickup rate per cell as an integer 0-100. Aggregated across setters via
   *  total_pickups / total_dials, not an average of per-setter rates. */
  pickupRate: number[][];
  /** Resource opt-ins (new leads from lead-magnet / opt-in traffic) per cell.
   *  Attributed to each setter's book so team-wide = sum of setter cells. */
  optIns: number[][];
  /** Show rate per cell as an integer 0-100 (% of booked meetings that
   *  actually showed up). Team-wide = booking-weighted mean across setters,
   *  so cells with no bookings fall back to the simple per-setter mean. */
  showRate: number[][];
}

export type HeatmapSetterKey = "All Setters" | string;

export interface Dashboard {
  label: string;
  scale: number;
  team: SetterStats;
  setters: SetterStats[];
  /** Keyed by "All Setters" or setter name. */
  heatmaps: Record<HeatmapSetterKey, WeeklyHeatmap>;
}

/** 0-indexed [0..1) deterministic noise so the example heatmap is stable across renders. */
function seededNoise(a: number, b: number, c: number, salt = 1): number {
  let h = Math.imul(a * 73856093 ^ b * 19349663 ^ c * 83492791 ^ salt * 2971215073, 2654435761);
  h = (h ^ (h >>> 13)) >>> 0;
  return ((h & 0xffff) / 0xffff);
}

const HEAT_HOUR_WEIGHT = [0.42, 0.78, 1.1, 1.2, 1.0, 1.15, 1.2, 1.12, 1.0, 0.86, 0.66, 0.42];
const HEAT_DAY_WEIGHT = [0.12, 1.0, 1.1, 1.0, 1.05, 0.9, 0.28];
const HEAT_SETTER_WEIGHT: Record<string, number> = {
  "James Boon": 1.22,
  "Natalie Borovska": 1.1,
  "Junior Samuels": 0.9,
  "David Pedzai": 0.72,
  Hamza: 1.15,
};
const HEAT_BASE_DIALS_PER_HOUR = 38;

// Opt-ins come from marketing traffic, not setter dials, so they follow a
// different shape: twin peaks around lunch and evening on weekdays, muted on
// weekends. Base tuned so a 5-setter team peaks around ~8-12 opt-ins/hour.
const OPT_IN_HOUR_WEIGHT = [0.5, 0.7, 0.9, 1.0, 1.15, 1.1, 1.0, 0.95, 0.9, 1.0, 1.15, 1.2];
const OPT_IN_DAY_WEIGHT = [0.5, 1.15, 1.2, 1.1, 1.05, 0.95, 0.55];
const OPT_IN_BASE_PER_HOUR = 2.1;

// Show rate is % of booked meetings that showed up. Its shape is driven by
// leads' daily rhythm, not setter effort: weekday midday is strongest (prospects
// honour calendar invites made that same morning), edges of the day and
// weekends are softer. Model as a per-day floor + a weekday-only midday bump:
//   rate = SHOW_BASE_BY_DAY[d] + SHOW_HOUR_BONUS[h] * SHOW_WEEKDAY_MULT[d]
// Tuned to sit around 68-82% on Tue-Thu 10a-4p, 48-62% on weekends and at the
// 8a/7p edges, then nudged by each setter's HEAT_SETTER_WEIGHT so stronger
// setters land a few points above the team mean.
const SHOW_BASE_BY_DAY = [50, 55, 60, 62, 60, 56, 50];
const SHOW_HOUR_BONUS = [0, 5, 12, 16, 15, 16, 18, 16, 14, 8, 3, 0];
const SHOW_WEEKDAY_MULT = [0, 1, 1, 1, 1, 1, 0];

function buildSetterHeatmap(setter: string, salt: number): WeeklyHeatmap {
  const setterMult = HEAT_SETTER_WEIGHT[setter] ?? 1;
  const dials: number[][] = [];
  const pickups: number[][] = [];
  const bookings: number[][] = [];
  const pickupRate: number[][] = [];
  const optIns: number[][] = [];
  const showRate: number[][] = [];
  const setterShowOffset = Math.round((setterMult - 1) * 8);
  for (let d = 0; d < 7; d++) {
    const dialRow: number[] = [];
    const pickupRow: number[] = [];
    const bookingRow: number[] = [];
    const rateRow: number[] = [];
    const optInRow: number[] = [];
    const showRow: number[] = [];
    for (let h = 0; h < 12; h++) {
      const noiseD = 0.82 + seededNoise(d, h, salt, 1) * 0.36;
      const rawDials = HEAT_BASE_DIALS_PER_HOUR * HEAT_HOUR_WEIGHT[h]! * HEAT_DAY_WEIGHT[d]! * setterMult * noiseD;
      const dialCount = Math.max(0, Math.round(rawDials));
      const rateBase = 0.15 + seededNoise(d, h, salt, 2) * 0.25;
      const pickupCount = Math.max(0, Math.round(dialCount * rateBase));
      const bookingRate = 0.01 + seededNoise(d, h, salt, 3) * 0.055;
      const bookingCount = Math.max(0, Math.round(pickupCount * bookingRate));
      const noiseO = 0.75 + seededNoise(d, h, salt, 4) * 0.5;
      const rawOpts = OPT_IN_BASE_PER_HOUR * OPT_IN_HOUR_WEIGHT[h]! * OPT_IN_DAY_WEIGHT[d]! * setterMult * noiseO;
      const optCount = Math.max(0, Math.round(rawOpts));
      // Show rate: day floor + weekday-only hour bump + +-3pt noise + setter bias.
      const showNoise = Math.round((seededNoise(d, h, salt, 5) - 0.5) * 6);
      const rawShow =
        SHOW_BASE_BY_DAY[d]! +
        SHOW_HOUR_BONUS[h]! * SHOW_WEEKDAY_MULT[d]! +
        showNoise +
        setterShowOffset;
      const showPct = Math.max(0, Math.min(95, rawShow));
      dialRow.push(dialCount);
      pickupRow.push(pickupCount);
      bookingRow.push(bookingCount);
      rateRow.push(dialCount > 0 ? Math.round((pickupCount / dialCount) * 100) : 0);
      optInRow.push(optCount);
      showRow.push(showPct);
    }
    dials.push(dialRow);
    pickups.push(pickupRow);
    bookings.push(bookingRow);
    pickupRate.push(rateRow);
    optIns.push(optInRow);
    showRate.push(showRow);
  }
  return { dials, pickups, bookings, pickupRate, optIns, showRate };
}

function sumHeatmaps(maps: WeeklyHeatmap[]): WeeklyHeatmap {
  const dials: number[][] = Array.from({ length: 7 }, () => Array<number>(12).fill(0));
  const pickups: number[][] = Array.from({ length: 7 }, () => Array<number>(12).fill(0));
  const bookings: number[][] = Array.from({ length: 7 }, () => Array<number>(12).fill(0));
  const optIns: number[][] = Array.from({ length: 7 }, () => Array<number>(12).fill(0));
  for (const m of maps) {
    for (let d = 0; d < 7; d++) {
      for (let h = 0; h < 12; h++) {
        dials[d]![h]! += m.dials[d]![h]!;
        pickups[d]![h]! += m.pickups[d]![h]!;
        bookings[d]![h]! += m.bookings[d]![h]!;
        optIns[d]![h]! += m.optIns[d]![h]!;
      }
    }
  }
  const pickupRate: number[][] = Array.from({ length: 7 }, () => Array<number>(12).fill(0));
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 12; h++) {
      const dd = dials[d]![h]!;
      pickupRate[d]![h] = dd > 0 ? Math.round((pickups[d]![h]! / dd) * 100) : 0;
    }
  }
  // Show rate across setters: booking-weighted mean so cells with more
  // bookings dominate the team rate. In cells where nobody booked, fall back
  // to the plain mean so the visual still reads as "roughly this time slot's
  // typical show rate" rather than a misleading 0%.
  const showRate: number[][] = Array.from({ length: 7 }, () => Array<number>(12).fill(0));
  for (let d = 0; d < 7; d++) {
    for (let h = 0; h < 12; h++) {
      let weighted = 0;
      let weight = 0;
      let plainSum = 0;
      for (const m of maps) {
        const b = m.bookings[d]![h]!;
        const r = m.showRate[d]![h]!;
        weighted += b * r;
        weight += b;
        plainSum += r;
      }
      showRate[d]![h] = weight > 0
        ? Math.round(weighted / weight)
        : Math.round(plainSum / Math.max(1, maps.length));
    }
  }
  return { dials, pickups, bookings, pickupRate, optIns, showRate };
}

export function heatmapMax(
  map: WeeklyHeatmap,
  metric: "dials" | "pickups" | "bookings" | "pickupRate" | "optIns" | "showRate",
): number {
  return Math.max(0, ...map[metric].flat());
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function statsFor(state: CrmState, setter: string | null, start: Date, end: Date): SetterStats {
  const dials = state.activities.filter(
    (a) => isDial(a) && inRange(a.at, start, end) && (setter == null || a.user === setter),
  );
  const connects = dials.filter((a) => a.outcome === "answered");
  const convos = connects.filter((a) => (a.durationSec ?? 0) >= CONVO_MIN_SECONDS);
  const talkSec = connects.reduce((sum, a) => sum + (a.durationSec ?? 0), 0);
  const hours = new Set<string>();
  for (const dial of dials) {
    const p = partsET(new Date(dial.at));
    hours.add(`${p.y}-${p.m}-${p.d}-${p.hour}`);
  }
  const dialerHoursMap = state.summit?.dialerHours ?? {};
  const dialerHours = setter == null
    ? Object.values(dialerHoursMap).reduce((sum, hr) => sum + (hr || 0), 0)
    : dialerHoursMap[setter] ?? 0;
  const opps = state.opportunities.filter((opp) => setter == null || leadSetter(state, opp.leadId) === setter);
  const sets = opps.filter((opp) => inRange(opp.setAt, start, end));
  const due = opps.filter((opp) => inRange(opp.demoAt, start, end));
  const shows = due.filter((opp) => opp.status === "Demo Completed" || opp.status === "Won");
  const missed = due.filter((opp) => opp.status === "No Show" || opp.status === "Cancelled");
  const demosDue = shows.length + missed.length;
  const speedSamples: number[] = [];
  for (const lead of state.leads) {
    if (setter != null && lead.setter !== setter) continue;
    if (!inRange(lead.createdAt, start, end)) continue;
    const first = state.activities
      .filter(
        (a) =>
          a.leadId === lead.id &&
          a.kind === "call" &&
          a.direction !== "inbound" &&
          new Date(a.at).getTime() >= new Date(lead.createdAt).getTime(),
      )
      .sort((a, b) => +new Date(a.at) - +new Date(b.at))[0];
    if (!first) continue;
    const mins = (new Date(first.at).getTime() - new Date(lead.createdAt).getTime()) / 60_000;
    if (mins >= 0 && mins <= 180) speedSamples.push(mins);
  }
  return {
    setter: setter ?? "Team",
    dials: dials.length,
    connects: connects.length,
    pickupPct: dials.length ? (connects.length / dials.length) * 100 : null,
    convos: convos.length,
    sets: sets.length,
    setRatePct: connects.length ? (sets.length / connects.length) * 100 : null,
    shows: shows.length,
    demosDue,
    showRatePct: demosDue ? (shows.length / demosDue) * 100 : null,
    speedMin: median(speedSamples),
    talkSec,
    dialerHours,
    dialsPerHour: dialerHours > 0 ? dials.length / dialerHours : null,
    pickupsPerHour: dialerHours > 0 ? connects.length / dialerHours : null,
    bookingsPerHour: dialerHours > 0 ? sets.length / dialerHours : null,
    activeHours: hours.size,
  };
}

export function buildDashboard(state: CrmState, key: RangeKey, now = new Date()): Dashboard {
  const range = rangeBounds(key, now);
  const setters = SETTERS.map((setter) => statsFor(state, setter, range.start, range.end));
  const teamBase = statsFor(state, null, range.start, range.end);
  const activeHours = setters.reduce((sum, row) => sum + row.activeHours, 0);
  const teamDialerHours = teamBase.dialerHours;
  const team: SetterStats = {
    ...teamBase,
    dialsPerHour: teamDialerHours > 0 ? teamBase.dials / teamDialerHours : null,
    pickupsPerHour: teamDialerHours > 0 ? teamBase.connects / teamDialerHours : null,
    bookingsPerHour: teamDialerHours > 0 ? teamBase.sets / teamDialerHours : null,
    activeHours,
  };
  // Weekly heatmaps per setter + team (example data; stable across renders).
  const salt = weeklyHeatmapSalt(now);
  const perSetter: Record<string, WeeklyHeatmap> = {};
  SETTERS.forEach((setter, idx) => {
    perSetter[setter] = buildSetterHeatmap(setter, salt + idx);
  });
  const heatmaps: Record<HeatmapSetterKey, WeeklyHeatmap> = {
    "All Setters": sumHeatmaps(Object.values(perSetter)),
    ...perSetter,
  };
  return {
    label: range.label,
    scale: weightScale(key, now),
    team,
    setters,
    heatmaps,
  };
}

function weeklyHeatmapSalt(now: Date): number {
  const p = partsET(now);
  const monday = new Date(Date.UTC(p.y, p.m - 1, p.d));
  const dow = monday.getUTCDay();
  const diff = (dow + 6) % 7;
  monday.setUTCDate(monday.getUTCDate() - diff);
  return monday.getUTCFullYear() * 10000 + (monday.getUTCMonth() + 1) * 100 + monday.getUTCDate();
}

export function scaledTarget(scale: number, setters: number = SETTERS.length) {
  return {
    dials: SETTER_TARGET.dials * scale * setters,
    connects: SETTER_TARGET.connects * scale * setters,
    pickupPct: SETTER_TARGET.pickupPct,
    convos: SETTER_TARGET.convos * scale * setters,
    sets: SETTER_TARGET.sets * scale * setters,
    setRatePct: SETTER_TARGET.setRatePct,
    showRatePct: SETTER_TARGET.showRatePct,
    speedMin: SETTER_TARGET.speedMin,
    talkSec: SETTER_TARGET.talkSec * scale * setters,
    dialsPerHour: SETTER_TARGET.dialsPerHour,
    pickupsPerHour: SETTER_TARGET.pickupsPerHour,
    bookingsPerHour: SETTER_TARGET.bookingsPerHour,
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

const OUTBOUND_VIA = new Set<Opportunity["bookedVia"]>([undefined, "setter", "outbound"]);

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
    const showed = opp.status === "Demo Completed" || opp.status === "Won";
    if (showed && inRange(opp.demoAt, wtd.start, wtd.end)) out.showedWtd += 1;
    if (showed && inRange(opp.demoAt, mtd.start, mtd.end)) out.showedMtd += 1;
    const cash = opp.status === "Won" && Number.isFinite(opp.value) ? opp.value : 0;
    if (cash && inRange(opp.demoAt, wtd.start, wtd.end)) out.cashWtd += cash;
    if (cash && inRange(opp.demoAt, mtd.start, mtd.end)) out.cashMtd += cash;
  }
  return out;
}

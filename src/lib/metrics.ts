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

export interface Dashboard {
  label: string;
  scale: number;
  team: SetterStats;
  setters: SetterStats[];
  heatmap: number[][];
  heatMax: number;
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
  const heatmap = Array.from({ length: 7 }, () => Array<number>(12).fill(0));
  for (const activity of state.activities) {
    if (!isDial(activity) || !inRange(activity.at, range.start, range.end)) continue;
    const p = partsET(new Date(activity.at));
    if (p.hour < 8 || p.hour > 19) continue;
    const wd = weekdayIndex(p.y, p.m, p.d);
    heatmap[wd]![p.hour - 8] += 1;
  }
  const heatMax = Math.max(0, ...heatmap.flat());
  return {
    label: range.label,
    scale: weightScale(key, now),
    team,
    setters,
    heatmap,
    heatMax,
  };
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

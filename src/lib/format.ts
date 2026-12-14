export interface Civil {
  y: number;
  m: number;
  d: number;
}

export interface EtParts extends Civil {
  hour: number;
  minute: number;
  weekday: string;
}

export function partsET(date: Date): EtParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  let hour = Number(get("hour"));
  if (hour === 24) hour = 0;
  return {
    y: Number(get("year")),
    m: Number(get("month")),
    d: Number(get("day")),
    hour,
    minute: Number(get("minute")),
    weekday: get("weekday"),
  };
}

export function shiftCivil(y: number, m: number, d: number, days: number): Civil {
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
}

export function civilInET(date: Date, offsetDays = 0): Civil {
  const p = partsET(date);
  return shiftCivil(p.y, p.m, p.d, -offsetDays);
}

export function weekdayIndex(y: number, m: number, d: number): number {
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Instant for a clock time in US Eastern. */
export function zonedETISO(y: number, m: number, d: number, hour: number, minute: number): string {
  let utc = Date.UTC(y, m - 1, d, hour, minute, 0);
  const hourInET = (ms: number) => {
    const raw = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      hourCycle: "h23",
    }).format(new Date(ms));
    const n = Number(raw);
    return n === 24 ? 0 : n;
  };
  for (let i = 0; i < 4; i++) {
    const got = hourInET(utc);
    if (got === hour) break;
    let delta = hour - got;
    if (delta > 12) delta -= 24;
    if (delta < -12) delta += 24;
    utc += delta * 3600_000;
  }
  return new Date(utc).toISOString();
}

export function atOffset(now: Date, offsetDays: number, hour: number, minute: number): string {
  const c = civilInET(now, offsetDays);
  return zonedETISO(c.y, c.m, c.d, hour, minute);
}

export function anchorToday(now = new Date()): string {
  const p = partsET(now);
  return `${p.y}-${String(p.m).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}

export function diffCivil(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  const a = Date.UTC(fy, fm - 1, fd);
  const b = Date.UTC(ty, tm - 1, td);
  return Math.round((b - a) / 86400000);
}

export function shiftISO(iso: string, days: number): string {
  if (!days) return iso;
  const p = partsET(new Date(iso));
  const c = shiftCivil(p.y, p.m, p.d, days);
  return zonedETISO(c.y, c.m, c.d, p.hour, p.minute);
}

export function sameETDay(iso: string, now = new Date()): boolean {
  const a = partsET(new Date(iso));
  const b = partsET(now);
  return a.y === b.y && a.m === b.m && a.d === b.d;
}

export function formatDay(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/New_York",
    day: "numeric",
    month: "short",
  }).format(new Date(iso));
}

export function formatDayYear(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/New_York",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatTime(iso: string): string {
  const t = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
  return `${t} ET`;
}

export function formatRowWhen(iso: string, now = new Date()): string {
  return sameETDay(iso, now) ? formatTime(iso) : formatDay(iso);
}

export function formatDuration(sec: number): string {
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (s === 0) return `${m}m`;
  return `${m}m ${s}s`;
}

export function formatTalk(totalSec: number): string {
  const mins = Math.round(totalSec / 60);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h}h ${m}m` : `${h}h`;
}

export function formatSpeed(mins: number | null): string {
  if (mins == null) return "—";
  if (mins < 90) return `${Math.round(mins)} min`;
  return `${(mins / 60).toFixed(1)} hr`;
}

export function formatPct(n: number | null): string {
  if (n == null || Number.isNaN(n)) return "—";
  return `${Math.round(n)}%`;
}

export function formatMoney(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0,
  }).format(n);
}

export function formatRangeLabel(start: Date, endExclusive: Date): string {
  const last = new Date(endExclusive.getTime() - 60_000);
  const a = formatDayYear(start.toISOString());
  const b = formatDayYear(last.toISOString());
  return a === b ? a : `${formatDay(start.toISOString())} – ${b}`;
}

export type Pace = "green" | "amber" | "red" | "neutral";

export function paceColor(actual: number | null, target: number, lowerIsBetter = false): Pace {
  if (actual == null || Number.isNaN(actual) || !target) return "neutral";
  const ratio = lowerIsBetter ? (actual === 0 ? 1 : target / actual) : actual / target;
  if (ratio >= 1) return "green";
  if (ratio >= 0.8) return "amber";
  return "red";
}

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] ?? name;
}

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

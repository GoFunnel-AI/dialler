/**
 * Estimate a lead's local time zone from their phone: US area codes and
 * UK (+44) — a +44 prefix resolves to Europe/London
 * so the Local Time column + calling-window logic work correctly for UK
 * leads. Anything else falls back to US Eastern.
 *
 * The outside-calling-window check uses local hour 8–19 (8am–7pm).
 */

type TzName =
  | "America/New_York"
  | "America/Chicago"
  | "America/Denver"
  | "America/Los_Angeles"
  | "Europe/London";

const AREA_TO_TZ: Record<string, TzName> = {
  // Eastern
  "212": "America/New_York",
  "215": "America/New_York",
  "404": "America/New_York",
  "617": "America/New_York",
  "646": "America/New_York",
  "786": "America/New_York",
  // Central
  "312": "America/Chicago",
  "512": "America/Chicago",
  // Mountain
  "303": "America/Denver",
  // Pacific
  "206": "America/Los_Angeles",
  "310": "America/Los_Angeles",
  "415": "America/Los_Angeles",
  "702": "America/Los_Angeles",
};

const TZ_LABEL: Record<TzName, string> = {
  "America/New_York": "ET",
  "America/Chicago": "CT",
  "America/Denver": "MT",
  "America/Los_Angeles": "PT",
  // Europe/London reports GMT in winter / BST in summer automatically via
  // Intl.DateTimeFormat — the "GMT" label here is a conservative fallback
  // used only when the formatter can't produce a tz abbreviation.
  "Europe/London": "GMT",
};

function areaCodeFromPhone(phone: string): string | undefined {
  // Match the (NNN) NNN-NNNN format, and also +1-NNN variants.
  const match = phone.match(/\((\d{3})\)/) ?? phone.match(/\+?1[^\d]?(\d{3})/);
  return match ? match[1] : undefined;
}

/** Lead phones that start with +44 (or 0044) are UK → Europe/London. */
function isUkPhone(phone: string): boolean {
  const stripped = phone.replace(/[^\d+]/g, "");
  return stripped.startsWith("+44") || stripped.startsWith("0044");
}

export function tzForPhone(phone: string | undefined | null): TzName {
  if (!phone) return "America/New_York";
  if (isUkPhone(phone)) return "Europe/London";
  const area = areaCodeFromPhone(phone);
  if (!area) return "America/New_York";
  return AREA_TO_TZ[area] ?? "America/New_York";
}

export function tzLabel(tz: TzName): string {
  return TZ_LABEL[tz];
}

export function localTimeString(tz: TzName, now = new Date()): string {
  const formatter = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: tz,
    timeZoneName: tz === "Europe/London" ? "short" : undefined,
  });
  if (tz === "Europe/London") {
    // en-US timeZoneName short returns "GMT" / "GMT+1" for London; map "GMT+1" → "BST".
    const parts = formatter.formatToParts(now);
    const tzPart = parts.find((p) => p.type === "timeZoneName")?.value ?? "GMT";
    const timeOnly = parts
      .filter((p) => p.type !== "timeZoneName" && p.type !== "literal")
      .map((p) => p.value)
      .join("");
    const trailingLiteral = parts
      .filter((p) => p.type === "literal")
      .map((p) => p.value)
      .join("")
      .trim();
    const prefix = trailingLiteral ? parts.map((p) => p.value).join("").replace(tzPart, "").trim() : timeOnly;
    const label = tzPart === "GMT" || tzPart === "GMT+0" ? "GMT" : tzPart === "GMT+1" ? "BST" : tzPart;
    return `${prefix} ${label}`.replace(/\s+/g, " ").trim();
  }
  return `${formatter.format(now)} ${TZ_LABEL[tz]}`;
}

/** The local hour by zone, for one minute: a list asks it once per lead. */
const hourNow = new Map<TzName, { minute: number; hour: number }>();

export function localHour(tz: TzName, now = new Date()): number {
  const minute = Math.floor(now.getTime() / 60_000);
  const had = hourNow.get(tz);
  if (had?.minute === minute) return had.hour;
  const hour = readLocalHour(tz, now);
  hourNow.set(tz, { minute, hour });
  return hour;
}

function readLocalHour(tz: TzName, now: Date): number {
  const formatter = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    hour12: false,
    timeZone: tz,
  });
  const parts = formatter.format(now).match(/\d+/);
  return parts ? Number(parts[0]) : 12;
}

/** Calling hours: 8 ≤ local hour < 21 (so 8:00 AM through 8:59 PM). */
export function withinCallWindow(tz: TzName, now = new Date()): boolean {
  // 17 Dec update: Raff set every smart list + dialer skip to the same
  // 8 AM–7 PM lead-local window (was 8 AM–9 PM).
  const hour = localHour(tz, now);
  return hour >= 8 && hour < 19;
}

/**
 * The "Time Zone Relevant" smart list uses a tighter window than the dial
 * guardrail — it surfaces leads whose local clock is in business hours
 * (9am–8pm) so the setter only sees people they can productively reach.
 */
export function withinBusinessHours(tz: TzName, now = new Date()): boolean {
  // 17 Dec update: unified to 8 AM–7 PM across every smart list and
  // Time Zone Relevant (was 9 AM–8 PM).
  const hour = localHour(tz, now);
  return hour >= 8 && hour < 19;
}

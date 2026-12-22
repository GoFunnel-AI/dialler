/**
 * Calls typed straight into a closer's Google Calendar, the pure part: which
 * events are sales calls and who they are with. Used by ./googleCalls.ts;
 * tested in ./googleCallsPlan.test.ts.
 *
 * A closer's calendar also holds private things, so an event counts only when
 * its title pairs the closer with someone ("Dana x Harry", "Dana & Harry
 * Mundi") or one of its guests is a contact in the CRM. Nothing else leaves
 * the server.
 */

export interface GoogleEvent {
  id: string;
  status?: string;
  summary?: string;
  description?: string;
  eventType?: string;
  visibility?: string;
  recurringEventId?: string;
  start?: { dateTime?: string };
  end?: { dateTime?: string };
  attendees?: { email?: string; self?: boolean; resource?: boolean; responseStatus?: string }[];
}

const MINUTE_MS = 60_000;
const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();
const firstWord = (s: string) => plain(s).split(/\s+/)[0] ?? "";

/** Calendly writes its cancel link into every event it makes; those already reach the CRM from Calendly itself. */
const FROM_CALENDLY = /powered by calendly|calendly\.com\/(cancellations|reschedulings)/i;
const CANCELLED = /^\W*cancel/i;
/** Words that make "Someone x Harry" a meeting of the team's own. */
const TEAM_MEETING =
  /\b(weekly|1[-:]1|one on one|team|training|huddle|stand-?up|onboarding|interview|lunch|check[- ]?in|test)\b/i;

/** The people in a title like "Dana x Harry": the one who isn't the closer, or "". */
export function leadInTitle(title: string, closer: string): string {
  if (TEAM_MEETING.test(title)) return "";
  const people = title
    .split(/\s+(?:x|&|and|with|w\/|<>|\+|-|–|\|)\s+|\s*(?:<>|\|)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  if (people.length < 2) return "";
  const at = people.findIndex((p) => firstWord(p) === firstWord(closer));
  if (at < 0) return "";
  return people.find((_, i) => i !== at) ?? "";
}

/** Guests from outside the company. */
export function outsideGuests(event: GoogleEvent, companyDomains: readonly string[]): string[] {
  return (event.attendees ?? [])
    .filter((a) => !a.self && !a.resource && a.email)
    .map((a) => a.email!.trim().toLowerCase())
    .filter((e) => !companyDomains.includes(e.split("@")[1] ?? ""));
}

/** False for anything that can't be a hand-booked sales call, whoever it is with. */
export function couldBeCall(event: GoogleEvent): boolean {
  if (event.status === "cancelled" || (event.eventType && event.eventType !== "default")) return false;
  if (event.visibility === "private" || event.visibility === "confidential") return false;
  if (event.recurringEventId || !event.start?.dateTime || !event.end?.dateTime) return false;
  const length = Date.parse(event.end.dateTime) - Date.parse(event.start.dateTime);
  if (!(length >= 10 * MINUTE_MS && length <= 180 * MINUTE_MS)) return false;
  if ((event.attendees ?? []).some((a) => a.self && a.responseStatus === "declined")) return false;
  return !FROM_CALENDLY.test(event.description ?? "") && !CANCELLED.test(event.summary ?? "");
}

/** Two of the team meeting each other: "Cameron x Harry" with only teammates invited, or a teammate's full name. */
export function isTeammate(name: string, event: GoogleEvent, outside: readonly string[], team: readonly string[]): boolean {
  if (team.some((t) => plain(t) === plain(name))) return true;
  const guests = (event.attendees ?? []).filter((a) => !a.self && !a.resource);
  return guests.length > 0 && outside.length === 0 && team.some((t) => firstWord(t) === plain(name));
}

/** "Harry Mundi=harry@example.com, Sam Lee=sam@example.com" */
export function parseCalendars(raw: string): { closer: string; calendarId: string }[] {
  return raw.split(",").flatMap((part) => {
    const at = part.indexOf("=");
    const closer = part.slice(0, at).trim();
    const calendarId = part.slice(at + 1).trim();
    return at > 0 && closer && calendarId ? [{ closer, calendarId }] : [];
  });
}

import type { Opportunity, OppStatus } from "../types";
import { formatDay, formatDayYear, formatTime, partsET } from "./format";

/** One booked call on a lead, as the lead page's Call Booked pill lists it. */
export interface BookedCall {
  id: string;
  at: string;
  status: OppStatus;
  /** Still to come and still on: green. Everything else is orange. */
  upcoming: boolean;
}

const CALLED_OFF = new Set<OppStatus>(["Cancelled", "Rescheduled"]);

/**
 * Every booked call on a lead: upcoming ones soonest first, then the rest newest first.
 * Upcoming means still "Demo Booked", with a time ahead of now: a call later today (Today's Sets)
 * counts, as does every call in My Future Sets (a day after today).
 * Lost deals are not calls (the calendar leaves them out too).
 */
export function bookedCallsForLead(leadId: string, opportunities: Opportunity[], now: Date): BookedCall[] {
  const nowMs = now.getTime();
  const calls = opportunities
    .filter((o) => o.leadId === leadId && o.status !== "Lost" && !Number.isNaN(Date.parse(o.demoAt)))
    .map((o) => ({
      id: o.id,
      at: o.demoAt,
      status: o.status,
      upcoming: o.status === "Demo Booked" && Date.parse(o.demoAt) > nowMs,
    }));
  return [
    ...calls.filter((c) => c.upcoming).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)),
    ...calls.filter((c) => !c.upcoming).sort((a, b) => Date.parse(b.at) - Date.parse(a.at)),
  ];
}

/**
 * The call the pill itself names: the next upcoming one, else the latest one that wasn't
 * called off, else (only called-off calls) the latest of those, worded as what happened to it.
 */
export function headlineCall(calls: BookedCall[]): { call: BookedCall; label: string } | null {
  const call = calls.find((c) => c.upcoming) ?? calls.find((c) => !CALLED_OFF.has(c.status)) ?? calls[0];
  if (!call) return null;
  return { call, label: CALLED_OFF.has(call.status) ? `Call ${call.status}` : "Call Booked" };
}

/** "Today", "Tomorrow" or "Yesterday" on the Eastern calendar, else null. */
export function relativeDayET(iso: string, now: Date): string | null {
  const a = partsET(new Date(iso));
  const b = partsET(now);
  const days = (Date.UTC(a.y, a.m - 1, a.d) - Date.UTC(b.y, b.m - 1, b.d)) / 86_400_000;
  return days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday" : null;
}

/** "Wed 30 Dec", with the year when it isn't this one. */
export function callDate(iso: string, now: Date): string {
  const p = partsET(new Date(iso));
  return `${p.weekday} ${p.y === partsET(now).y ? formatDay(iso) : formatDayYear(iso)}`;
}

/** "Tomorrow 10:00 AM ET" or "Wed 30 Dec 10:00 AM ET". */
export function callWhen(iso: string, now: Date): string {
  return `${relativeDayET(iso, now) ?? callDate(iso, now)} ${formatTime(iso)}`;
}

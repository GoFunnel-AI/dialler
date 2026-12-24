/**
 * Formatters and resolvers used by the smart-list column system in
 * `src/components/LeadList.tsx`. Dec 2026 (Raff): Time of Opt-In, Time of
 * Booking, Closed Date, Time Zone, and latest-disposition helpers that keep
 * every list rendering a consistent US-Eastern-time story.
 */

import { forLead } from "./byLead";
import type { CrmState, Lead, Opportunity } from "../types";
import { sameETDay } from "./format";
import {
  findAnyDisposition,
  findPostCallDisposition,
  findPreCallDisposition,
  postCallPillClass,
  preCallPillClass,
  type PreCallDisposition,
  type PostCallDisposition,
} from "./dispositions";
import { tzForPhone } from "./leadTz";

/**
 * Hard-US-Eastern time formatter, e.g. `"2:41 PM EST"`. Raff asked for a
 * literal "EST" label (not DST-aware "EDT") so the copy reads
 * consistently in December. We render the time in `America/New_York` so
 * clock values are correct, then append the static "EST" label.
 */
export function formatTimeEst(iso: string | undefined | null): string {
  if (!iso) return "—";
  const t = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
  return `${t} EST`;
}

/**
 * Day + time in US Eastern, with `Today` or a short month-day prefix, e.g.
 * `"Today · 1:15 PM EST"` or `"Dec 22 · 11:00 AM EST"`. Used for the
 * Time of Opt-In column on Speed To Lead and the Time of Booking column
 * on Direct Bookings.
 */
export function formatDayAndTimeEst(iso: string | undefined | null, now = new Date()): string {
  if (!iso) return "—";
  const time = formatTimeEst(iso);
  if (sameETDay(iso, now)) return `Today · ${time}`;
  const day = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
  }).format(new Date(iso));
  return `${day} · ${time}`;
}

/** Closed-date formatter for the RGA Signed Clients list, e.g. `"Dec 14, 2026"`. */
export function formatClosedDate(iso: string | undefined | null): string {
  if (!iso) return "—";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(iso));
}

/**
 * Timezone label with UTC offset, e.g. `"EST (UTC-5)"`, `"PST (UTC-8)"`,
 * `"CST (UTC-6)"`, `"MST (UTC-7)"`, `"GMT (UTC+0)"`. Static, standard-time
 * labels (no daylight-saving switch).
 */
export function tzOffsetLabel(phone: string | undefined | null): string {
  const tz = tzForPhone(phone);
  switch (tz) {
    case "America/New_York":
      return "EST (UTC-5)";
    case "America/Chicago":
      return "CST (UTC-6)";
    case "America/Denver":
      return "MST (UTC-7)";
    case "America/Los_Angeles":
      return "PST (UTC-8)";
    case "Europe/London":
      return "GMT (UTC+0)";
  }
}

/**
 * The next booked call on the lead: the soonest still-"Demo Booked" call that hasn't
 * happened yet (calls already past are left out). Used by the Direct Bookings list's
 * Time of Booking column and for sorting.
 */
export function timeOfBookingFor(
  leadId: string,
  opportunities: Opportunity[],
  now = new Date(),
): string | undefined {
  const nowMs = now.getTime();
  const opp = forLead(opportunities, leadId)
    .filter((o) => o.status === "Demo Booked" && Date.parse(o.demoAt) > nowMs)
    .sort((a, b) => +new Date(a.demoAt) - +new Date(b.demoAt))[0];
  return opp?.demoAt;
}

/** The won opportunity's demo date — used as the Closed Date for RGA lists. */
export function closedDateFor(
  leadId: string,
  opportunities: Opportunity[],
): string | undefined {
  const wonOpps = forLead(opportunities, leadId)
    .filter((o) => o.status === "Won")
    .sort((a, b) => +new Date(b.demoAt) - +new Date(a.demoAt));
  return wonOpps[0]?.demoAt ?? wonOpps[0]?.setAt;
}

export type ResolvedDisposition =
  | {
      kind: "pre";
      disposition: PreCallDisposition;
      at?: string;
    }
  | {
      kind: "post";
      disposition: PostCallDisposition;
      at?: string;
    };

/**
 * Resolve the latest disposition tagged on this lead, looking across the
 * lead's own Pre-/Post-Call fields and any opportunity-level Post-Call
 * tags. Dec 2026 (Raff): drives the Disposition column shown on
 * My Nurture (and the parked Shared Nurture).
 */
export function latestDispositionFor(
  lead: Pick<Lead, "id" | "preCallDisposition" | "preCallDispositionAt" | "postCallDisposition" | "postCallDispositionAt">,
  opportunities: Opportunity[],
): ResolvedDisposition | null {
  const candidates: ResolvedDisposition[] = [];
  if (lead.postCallDisposition) {
    const d = findPostCallDisposition(lead.postCallDisposition);
    if (d) candidates.push({ kind: "post", disposition: d, at: lead.postCallDispositionAt });
  }
  if (lead.preCallDisposition) {
    const d = findPreCallDisposition(lead.preCallDisposition);
    if (d) candidates.push({ kind: "pre", disposition: d, at: lead.preCallDispositionAt });
  }
  for (const opp of forLead(opportunities, lead.id)) {
    if (!opp.postCallDisposition) continue;
    const d = findPostCallDisposition(opp.postCallDisposition);
    if (d) candidates.push({ kind: "post", disposition: d, at: opp.postCallDispositionAt });
  }
  if (!candidates.length) return null;
  candidates.sort((a, b) => {
    const at = a.at ? new Date(a.at).getTime() : 0;
    const bt = b.at ? new Date(b.at).getTime() : 0;
    return bt - at;
  });
  return candidates[0] ?? null;
}

/** Pastel pill class for a resolved disposition — dark-glass safe. */
export function dispositionPillClass(resolved: ResolvedDisposition | null): string {
  if (!resolved) return "border border-white/15 bg-white/[0.04] text-slate-400";
  return resolved.kind === "pre"
    ? preCallPillClass(resolved.disposition.tone)
    : postCallPillClass(resolved.disposition.tone);
}

/** Human-readable disposition name. */
export function dispositionText(resolved: ResolvedDisposition | null, placeholder = "Not Set"): string {
  if (!resolved) return placeholder;
  return resolved.disposition.label;
}

// Lets helpers import findAnyDisposition without pulling it in separately.
export { findAnyDisposition };

/**
 * Resolve the most recent inbound channel (Inbox, and the parked Positive EM/TXT): `"sms"` or
 * `"email"`, falling back to `null` when no inbound reply exists (then the
 * Channel cell shows a muted fallback).
 */
export function latestInboundChannel(
  leadId: string,
  state: CrmState,
): "sms" | "email" | "call" | "missed" | null {
  const inbound = forLead(state.activities, leadId)
    .filter((a) => a.direction === "inbound" && (a.kind === "sms" || a.kind === "email" || a.kind === "call"))
    .sort((a, b) => +new Date(b.at) - +new Date(a.at))[0];
  if (inbound?.kind === "sms") return "sms";
  if (inbound?.kind === "email") return "email";
  if (inbound?.kind === "call") return inbound.outcome === "answered" ? "call" : "missed";
  return null;
}

/**
 * push-stops, the pure part: which phones the CRM wants off the dialer's
 * lists, and what to send to get there given what it already sent. Run by
 * ./pushStops.ts every minute; tested in ./pushStopsPlan.test.ts.
 *
 * The rule (owner, 2026-12-22) lives in `stopReason` alone, so it is one
 * place to change. Everything else here is bookkeeping:
 * - a lead's phones come from its contacts; a phone that isn't a usable US
 *   number is skipped;
 * - a Do Not Call lead is skipped both ways (never stopped, its stop never
 *   released): the push-dnc lane owns those;
 * - a phone two leads share is stopped if either lead needs it;
 * - only stops the CRM made (`sent`, from its own table) are ever released.
 */

import type { LeadStatus, OppStatus } from "../src/types.js";

/** A set in one of these means the lead is booked: stop dialing. Most advanced first (it names the reason). */
export const STOP_SET_STATUSES: readonly OppStatus[] = ["Won", "Demo Completed", "Rescheduled", "Demo Booked"];
/** A lead with one of these statuses is not worth dialing: stop. */
export const STOP_LEAD_STATUSES: readonly LeadStatus[] = ["Bad Fit", "Unqualified"];

/** Why this lead should not be auto-dialed ("booked: Demo Booked", "lead: Bad Fit"), or null when it may be. */
export function stopReason(leadStatus: string, setStatuses: readonly string[]): string | null {
  const set = STOP_SET_STATUSES.find((s) => setStatuses.includes(s));
  if (set) return `booked: ${set}`;
  if ((STOP_LEAD_STATUSES as readonly string[]).includes(leadStatus)) return `lead: ${leadStatus}`;
  return null;
}

/**
 * A US/Canada number the dialer can stop: 10 digits (an 11-digit one starting
 * with 1 loses the 1), area code and exchange not starting with 0 or 1.
 * Anything else (a foreign number, a short one, an empty field) is null.
 */
export function dialablePhone(raw: string | null | undefined): string | null {
  let digits = (raw ?? "").replace(/\D+/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) ? digits : null;
}

export interface CrmLeadRow {
  id: string;
  status: string;
  dnc: boolean;
}
export interface CrmSetRow {
  leadId: string;
  status: string;
}
export interface CrmContactRow {
  leadId: string;
  phone: string;
}
/** A stop the CRM sent and hasn't released (crm_dialer_stops, released_at is null). */
export interface SentStop {
  phone10: string;
  reason: string;
  leadId: string;
}

export interface StopsPlan {
  /** Phones to stop now, with why and the lead that needs it. */
  stop: SentStop[];
  /** Phones whose CRM stop no longer applies: release them. */
  release: string[];
  /** Phones the CRM wants off the lists (already stopped or in `stop`). */
  wanted: number;
  /** Stops and releases left for the next run (over `max`). */
  waiting: number;
}

export function planStops(input: {
  leads: readonly CrmLeadRow[];
  sets: readonly CrmSetRow[];
  contacts: readonly CrmContactRow[];
  sent: readonly SentStop[];
  /** Most stops, and most releases, to send in one run. */
  max: number;
}): StopsPlan {
  const leads = new Map(input.leads.map((l) => [l.id, l]));
  const setsOf = new Map<string, string[]>();
  for (const s of input.sets) setsOf.set(s.leadId, [...(setsOf.get(s.leadId) ?? []), s.status]);

  const wanted = new Map<string, SentStop>();
  /** Phones of Do Not Call leads: left alone. */
  const dncPhones = new Set<string>();
  const contacts = [...input.contacts].sort((a, b) => a.leadId.localeCompare(b.leadId) || a.phone.localeCompare(b.phone));
  for (const c of contacts) {
    const lead = leads.get(c.leadId);
    const phone10 = dialablePhone(c.phone);
    if (!lead || !phone10) continue;
    if (lead.dnc) {
      dncPhones.add(phone10);
      continue;
    }
    const reason = stopReason(lead.status, setsOf.get(lead.id) ?? []);
    if (reason && !wanted.has(phone10)) wanted.set(phone10, { phone10, reason, leadId: lead.id });
  }

  const sent = new Set(input.sent.map((s) => s.phone10));
  const stop = [...wanted.values()].filter((w) => !sent.has(w.phone10));
  const release = input.sent.map((s) => s.phone10).filter((p) => !wanted.has(p) && !dncPhones.has(p));
  return {
    stop: stop.slice(0, input.max),
    release: release.slice(0, input.max),
    wanted: wanted.size,
    waiting: Math.max(0, stop.length - input.max) + Math.max(0, release.length - input.max),
  };
}

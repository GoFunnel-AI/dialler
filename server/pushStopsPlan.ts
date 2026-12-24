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
 *
 * Which lists a stop reaches (plan §6, Phase 1 PR 6). While no engine list has
 * a GoFunnel list (no crm_engine_lists.gf_list_id set: the engine isn't live),
 * the stop is sent exactly as before, unscoped (every list, hidden hand-dial
 * and inbound lists included). From the first gf_list_id on: every dialer list
 * in the workspace EXCEPT the list engine's own lists, so
 * a booked lead the engine keeps on a post-booking list (Direct Bookings,
 * Webinar Direct, NS/CA/RS) isn't taken off it. The stop names those lists in
 * `scope: { list_ids }` (`stopScopes`); with no list left to name, nothing is
 * sent: never an unscoped stop, which would reach every list.
 */

import type { LeadStatus, OppStatus } from "../src/types.js";
import type { GofunnelAnswer } from "./gofunnel.js";
import { nanpPhone10 } from "../src/lib/callable.js";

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
  return nanpPhone10(raw);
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

/** The dialer takes at most 100 list ids in one stop's scope (`POST /stops`, `scope.list_ids`). */
export const MAX_SCOPE_LISTS = 100;
/** GET /lists answers at most 100 a page. */
const LISTS_PAGE = 100;
/** Stop paging after this many pages (10,000 lists): a longer answer is treated as an error. */
const MAX_LIST_PAGES = 100;

export type StopsRest = (method: "GET" | "POST", path: string, body?: unknown) => Promise<GofunnelAnswer<unknown>>;

type ListsPage = { data?: { id?: string }[]; has_more?: boolean; next_after?: string | null; error?: { code?: string; message?: string } };

/**
 * Every list in the dialer workspace (GET /lists, page by page). The dialer
 * answers root lists only; a stop scoped to a root also reaches its per-campaign
 * copies. Throws when a page isn't answered, so the run sends no stop at all
 * rather than one with a partial scope.
 */
export async function readDialerListIds(rest: StopsRest): Promise<string[]> {
  const ids: string[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_LIST_PAGES; page++) {
    const path: string = `/lists?limit=${LISTS_PAGE}${after ? `&after=${encodeURIComponent(after)}` : ""}`;
    const { status, body } = (await rest("GET", path)) as { status: number; body: ListsPage };
    if (status !== 200) throw new Error(`lists: ${status} ${body?.error?.code ?? ""} ${body?.error?.message ?? ""}`.trim());
    for (const l of body.data ?? []) if (typeof l.id === "string" && l.id) ids.push(l.id);
    if (!body.has_more) return ids;
    if (!body.next_after) throw new Error("lists: has_more without next_after");
    after = body.next_after;
  }
  throw new Error(`lists: more than ${MAX_LIST_PAGES * LISTS_PAGE} lists`);
}

/**
 * The `scope` of each stop request: the dialer's lists minus the engine's,
 * at most MAX_SCOPE_LISTS per request. Empty when no list is left: the caller
 * then sends nothing.
 */
export function stopScopes(dialerListIds: readonly string[], engineListIds: readonly (string | null)[]): { list_ids: string[] }[] {
  const engine = new Set(engineListIds.filter((id): id is string => !!id).map((id) => id.toLowerCase()));
  const keep = [...new Set(dialerListIds.map((id) => id.toLowerCase()))].filter((id) => !engine.has(id)).sort();
  const scopes: { list_ids: string[] }[] = [];
  for (let i = 0; i < keep.length; i += MAX_SCOPE_LISTS) scopes.push({ list_ids: keep.slice(i, i + MAX_SCOPE_LISTS) });
  return scopes;
}

/** True once any engine list has a GoFunnel list: from then on stops are scoped (`stopScopes`). */
export function engineListsLive(engineListIds: readonly (string | null)[]): boolean {
  return engineListIds.some((id) => !!id);
}

/** "unscoped": the engine isn't live, send the stop as before (no `scope`, every list). */
export type StopScopes = "unscoped" | readonly { list_ids: string[] }[];

/**
 * The POST /stops bodies for these people: unscoped, one body with no `scope`
 * (as before the engine); scoped, one per scope chunk, and none when no
 * non-engine list is left (never an unscoped stop once the engine is live).
 */
export function stopBodies(
  stops: readonly { phone: string; reason: string }[],
  scopes: StopScopes,
): { stops: { phone: string; reason: string }[]; scope?: { list_ids: string[] } }[] {
  if (!stops.length) return [];
  if (scopes === "unscoped") return [{ stops: [...stops] }];
  return scopes.filter((s) => s.list_ids.length > 0).map((scope) => ({ stops: [...stops], scope }));
}

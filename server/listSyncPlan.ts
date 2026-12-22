/**
 * The rules of the smart-list sync (server/listSync.ts): who belongs on a
 * smart list's dialer list, and what to add or remove to get there. No
 * database and no network, so it is all unit-tested (listSyncPlan.test.ts).
 *
 * On the dialer list: every lead on the smart list, by its first usable
 * US/Canada phone, except
 * - a Do Not Call lead, and any phone a Do Not Call lead has;
 * - a lead the CRM stops (booked, completed, won, bad fit, unqualified:
 *   `stopReason`), and any phone such a lead has;
 * - a phone already on another smart list's dialer list, so nobody is dialed
 *   from two lists.
 * The smart lists' "only while it's daytime for the lead" rule is left out
 * here: the dialer keeps calling hours itself, and people would otherwise come
 * and go every hour.
 */

import type { CrmState } from "../src/types.js";
import { findView, leadsInView } from "../src/lib/views.js";
import { DIALER_VIEWS, type DialerListPreview } from "../src/lib/dialerViews.js";
import { dialablePhone, stopReason } from "./pushStopsPlan.js";
import { personFor } from "./pushLeadsPlan.js";

export type SyncRecords = Pick<CrmState, "leads" | "contacts" | "opportunities" | "activities">;

/** One contact as POST /lists/{id}/contacts takes it. */
export interface DialerContact {
  phone: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  /** "CRM lead id" is how a call finds its lead again (server/dialerEvents.ts). */
  fields: Record<string, string>;
}

export interface Wanted {
  phone10: string;
  leadId: string;
  contact: DialerContact;
}

export interface MemberRow {
  phone10: string;
  state: "sent" | "held";
}

/** Phones the auto-dialer must not call, whichever list they come from. */
function blockedPhones(records: SyncRecords): { dnc: Set<string>; stopped: Set<string>; stoppedLeads: Set<string> } {
  const sets = new Map<string, string[]>();
  for (const o of records.opportunities) sets.set(o.leadId, [...(sets.get(o.leadId) ?? []), o.status]);
  const dncLeads = new Set<string>();
  const stoppedLeads = new Set<string>();
  for (const l of records.leads) {
    if (l.dnc === true) dncLeads.add(l.id);
    else if (stopReason(l.status, sets.get(l.id) ?? [])) stoppedLeads.add(l.id);
  }
  const dnc = new Set<string>();
  const stopped = new Set<string>();
  for (const c of records.contacts) {
    const phone10 = dialablePhone(c.phone);
    if (!phone10) continue;
    if (dncLeads.has(c.leadId)) dnc.add(phone10);
    else if (stoppedLeads.has(c.leadId)) stopped.add(phone10);
  }
  return { dnc, stopped, stoppedLeads };
}

/** Everyone who belongs on this smart list's dialer list right now, and who was kept off. */
export function wantedFor(
  viewId: string,
  records: SyncRecords,
  onOtherLists: ReadonlySet<string>,
  now: Date,
): { wanted: Map<string, Wanted>; kept: DialerListPreview["kept"] } {
  const kept = { dnc: 0, bookedOrBadFit: 0, noUsPhone: 0, samePhone: 0, onOtherList: 0 };
  const wanted = new Map<string, Wanted>();
  if (!Object.hasOwn(DIALER_VIEWS, viewId)) return { wanted, kept };

  // No contacts: every lead counts as inside its calling hours (see above).
  const state = { ...records, contacts: [], tasks: [] } as unknown as CrmState;
  const view = findView(viewId);
  const leads = viewId === "leads" ? records.leads : view ? leadsInView(view, state, now) : [];

  const contacts = new Map<string, SyncRecords["contacts"]>();
  for (const c of records.contacts) {
    const own = contacts.get(c.leadId);
    if (own) own.push(c);
    else contacts.set(c.leadId, [c]);
  }
  const blocked = blockedPhones(records);

  for (const lead of leads) {
    if (lead.dnc === true) {
      kept.dnc++;
      continue;
    }
    if (blocked.stoppedLeads.has(lead.id)) {
      kept.bookedOrBadFit++;
      continue;
    }
    const contact = contacts.get(lead.id)?.find((c) => dialablePhone(c.phone));
    const phone10 = contact ? dialablePhone(contact.phone) : null;
    if (!contact || !phone10) kept.noUsPhone++;
    else if (blocked.dnc.has(phone10)) kept.dnc++;
    else if (blocked.stopped.has(phone10)) kept.bookedOrBadFit++;
    else if (wanted.has(phone10)) kept.samePhone++;
    else if (onOtherLists.has(phone10)) kept.onOtherList++;
    else {
      const p = personFor(lead, contact, phone10);
      wanted.set(phone10, {
        phone10,
        leadId: lead.id,
        contact: {
          phone: p.phone,
          ...(p.firstName ? { first_name: p.firstName } : {}),
          ...(p.lastName ? { last_name: p.lastName } : {}),
          ...(p.email ? { email: p.email } : {}),
          fields: { "CRM lead id": lead.id, ...(lead.sourceDetail ? { Source: lead.sourceDetail.slice(0, 200) } : {}) },
        },
      });
    }
  }
  return { wanted, kept };
}

/** What changes: people to add, people to take off, and held-back rows to forget. */
export function diffMembers(wanted: ReadonlyMap<string, Wanted>, members: readonly MemberRow[]) {
  const known = new Set(members.map((m) => m.phone10));
  const gone = members.filter((m) => !wanted.has(m.phone10));
  return {
    add: [...wanted.values()].filter((w) => !known.has(w.phone10)),
    remove: gone.filter((m) => m.state === "sent").map((m) => m.phone10),
    forget: gone.filter((m) => m.state === "held").map((m) => m.phone10),
  };
}

/** The dialer's answer to one batch: which people it held back or refused, and why. The rest are on the list. */
export function heldBack(answer: unknown, size: number): Map<number, string> {
  const a = (answer ?? {}) as { suppressed_contacts?: unknown; rejected?: unknown };
  const held = new Map<number, string>();
  for (const rows of [a.suppressed_contacts, a.rejected]) {
    for (const raw of Array.isArray(rows) ? rows : []) {
      const r = (raw ?? {}) as { index?: unknown; reason?: unknown };
      if (typeof r.index !== "number" || r.index < 0 || r.index >= size) continue;
      held.set(r.index, (typeof r.reason === "string" && r.reason ? r.reason : "held back").slice(0, 200));
    }
  }
  return held;
}

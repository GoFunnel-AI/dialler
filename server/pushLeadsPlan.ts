/**
 * The rules of the lead push (server/pushLeads.ts), kept free of the database
 * and the dialer so they can be tested: which CRM leads go to the dialer list,
 * what each person looks like to the dialer, and what the dialer's answer means.
 *
 * A lead goes when all of these hold:
 * - it was made in the CRM: its id doesn't start with `gf-` (the lead sync and
 *   the dialer's webhooks make `gf-lead-…`) and the lead sync has no record of
 *   it (crm_dialer_leads);
 * - it isn't marked Do Not Call;
 * - one of its contacts has a usable US phone.
 * Whether pushing is on, and whether the lead was already here when it was
 * switched on, is decided by the caller (the `before` rows).
 */

import { usPhone10 } from "./inputs.js";

/** How a lead stands in crm_pushed_leads (see its migration). */
export type PushState = "before" | "waiting" | "sent" | "on_list" | "held" | "failed" | "gave_up";

/** A send that failed this many times is not tried again. */
export const MAX_ATTEMPTS = 5;

/** One CRM lead the push may still have to send (no row yet, or `waiting` / `failed`). */
export interface Candidate {
  leadId: string;
  lead: { name?: unknown; dnc?: unknown };
  /** The lead's contacts, oldest first. */
  contacts: { name?: unknown; email?: unknown; phone?: unknown }[];
  /** True when the lead sync has a crm_dialer_leads row pointing at this lead. */
  fromDialer: boolean;
  row: { state: PushState; attempts: number } | null;
}

/** One person as the dialer's `add_leads` takes it. */
export interface Person {
  phone: string;
  firstName?: string;
  lastName?: string;
  email?: string;
}

export interface Send {
  leadId: string;
  phone10: string;
  person: Person;
  /** Failed sends so far. */
  attempts: number;
}

export type WaitReason = "dnc" | "no_phone";

export interface PushPlan {
  send: Send[];
  wait: { leadId: string; reason: WaitReason }[];
}

/** True for a lead the CRM made (not the lead sync or the dialer's webhooks). */
export function madeInCrm(leadId: string): boolean {
  return !leadId.startsWith("gf-");
}

const text = (v: unknown, max = 100): string => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The person the dialer gets for this lead and contact. */
export function personFor(lead: Candidate["lead"], contact: Candidate["contacts"][number], phone10: string): Person {
  const person: Person = { phone: `+1${phone10}` };
  const name = text(contact.name, 200) || text(lead.name, 200);
  const [first, ...rest] = name ? name.split(" ") : [];
  if (first) person.firstName = first.slice(0, 100);
  if (rest.length) person.lastName = rest.join(" ").slice(0, 100);
  const email = text(contact.email, 254);
  if (EMAIL.test(email)) person.email = email;
  return person;
}

/** What to send and what waits, given the leads still open. */
export function planPush(candidates: Candidate[]): PushPlan {
  const plan: PushPlan = { send: [], wait: [] };
  for (const c of candidates) {
    if (!madeInCrm(c.leadId) || c.fromDialer) continue;
    if (c.row && c.row.state !== "waiting" && c.row.state !== "failed") continue;
    if (c.lead.dnc === true) {
      plan.wait.push({ leadId: c.leadId, reason: "dnc" });
      continue;
    }
    const contact = c.contacts.find((x) => usPhone10(x.phone));
    const phone10 = contact ? usPhone10(contact.phone) : null;
    if (!contact || !phone10) {
      plan.wait.push({ leadId: c.leadId, reason: "no_phone" });
      continue;
    }
    plan.send.push({ leadId: c.leadId, phone10, person: personFor(c.lead, contact, phone10), attempts: c.row?.attempts ?? 0 });
  }
  return plan;
}

/** What the dialer did with one person, read from `add_leads`' answer. */
export function readAddAnswer(answer: unknown): { state: "sent" | "on_list" | "held"; reason: string | null } {
  const a = (answer && typeof answer === "object" ? answer : {}) as {
    added?: unknown;
    alreadyInList?: unknown;
    suppressedContacts?: { reason?: unknown; message?: unknown }[];
    rejected?: { reason?: unknown }[];
  };
  if (typeof a.added === "number" && a.added > 0) return { state: "sent", reason: null };
  const suppressed = Array.isArray(a.suppressedContacts) ? a.suppressedContacts[0] : undefined;
  if (suppressed) return { state: "held", reason: text(suppressed.reason, 100) || text(suppressed.message, 300) || "held back" };
  const rejected = Array.isArray(a.rejected) ? a.rejected[0] : undefined;
  if (rejected) return { state: "held", reason: text(rejected.reason, 300) || "rejected" };
  if (typeof a.alreadyInList === "number" && a.alreadyInList > 0) return { state: "on_list", reason: "already on the list" };
  return { state: "held", reason: "not added (no reason given)" };
}

/** A failed send: tried again next run, until MAX_ATTEMPTS. */
export function afterFailure(attemptsBefore: number): { state: "failed" | "gave_up"; attempts: number } {
  const attempts = attemptsBefore + 1;
  return { state: attempts >= MAX_ATTEMPTS ? "gave_up" : "failed", attempts };
}

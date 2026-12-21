/**
 * The lead sync's decisions, with no network or database (server/leadSync.ts
 * does the reading and writing), so every rule here is unit tested.
 *
 * Where a lead comes from: the dialer's MCP tool `list(entity="lead")`, newest
 * first, 100 a page at most. Each row (lib/mcp/dialer/shape.ts
 * `workspaceLeadsForAi` in the gofunnel repo) maps like this:
 *
 * | Dialer            | CRM                                                        |
 * |-------------------|------------------------------------------------------------|
 * | id                | Lead.id `gf-lead-<id>`, Contact.id `gf-contact-<id>`        |
 * | name (or null)    | Lead.name + Contact.name (no name: the phone number)       |
 * | phone (+1…)       | Contact.phone, written (863) 206-2160 like the CRM's own   |
 * | email (or null)   | Contact.email                                              |
 * | createdAt         | Lead.createdAt (drives Urgent Dials 3m and Speed To Lead)  |
 * | dialer[].list     | Lead.sourceDetail (the dial lists it came in on)           |
 * | dialer[].campaign | Lead.campaignName                                          |
 *
 * The dialer sends no ad source, so source / channel / funnel are read from
 * the names of the first dial lists a lead lands on (`sourceFields`): a list
 * or campaign named "webinar" is a webinar lead, "resource" or "lead magnet" a
 * Resource Opt-In, "organic" organic traffic; anything else is a paid Offer
 * lead from Facebook, the CRM's own default.
 *
 * Who owns which field: the dialer owns name, phone, email and where the lead
 * came in (the fields above). Everything else (status, setter, owner, closer,
 * locks, files, notes, dispositions) is the team's: set once, when the lead is
 * created, and never touched again. A later run writes a dialer field only
 * when the dialer's own value changed since the last run (`dialerChanges`), so
 * an edit made in the CRM stays until the dialer itself changes that field.
 */

import type { Contact, Lead, Notification } from "../src/types.js";

/** A lead that came in this recently gets a New Lead card when the sync first sees it. */
export const CARD_WINDOW_MS = 10 * 60 * 1000;

/** One row of `list(entity="lead")`, as far as the sync reads it. */
export interface DialerLead {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
  /** The dial lists it is on (empty: none yet). */
  lists: string[];
  /** The campaigns dialing those lists. */
  campaigns: string[];
}

/** What the dialer said about a lead, as last written to the CRM. */
export interface DialerSnapshot {
  name: string | null;
  phone: string | null;
  email: string | null;
  lists: string[];
  campaigns: string[];
}

export const leadIdFor = (dialerLeadId: string) => `gf-lead-${dialerLeadId}`;
export const contactIdFor = (dialerLeadId: string) => `gf-contact-${dialerLeadId}`;

/** A dialer id the CRM can use in its own ids (the dialer's are UUIDs). */
const DIALER_ID = /^[A-Za-z0-9_-]{1,90}$/;
/** Longest name / email / list name kept, in characters; at most this many lists and campaigns. */
const MAX_TEXT = 120;
const MAX_PHONE = 40;
const MAX_PLACES = 10;
// The database refuses a NUL in JSON and a half surrogate pair: one such value would stop every run.
const CONTROL = /[\u0000-\u001f\u007f]/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

/** A dialer value the database will always take: trimmed, control characters out, at most `max` characters. */
function text(v: unknown, max = MAX_TEXT): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(CONTROL, " ").replace(LONE_SURROGATE, "\uFFFD").trim();
  return s ? Array.from(s).slice(0, max).join("").trim() : null;
}
const unique = (values: (string | null)[]): string[] =>
  [...new Set(values.filter((v): v is string => v !== null))].slice(0, MAX_PLACES);

/**
 * Reads one page of the tool's answer. A row without a usable id or a readable
 * createdAt is skipped (and counted), never sent on: one bad row must not
 * stop the sync.
 */
export function readLeadPage(answer: unknown): { leads: DialerLead[]; morePages: boolean; skipped: number } {
  const a = (answer ?? {}) as { leads?: unknown; morePages?: unknown };
  const rows = Array.isArray(a.leads) ? (a.leads as Record<string, unknown>[]) : [];
  const leads: DialerLead[] = [];
  let skipped = 0;
  for (const r of rows) {
    const id = typeof r?.id === "string" && DIALER_ID.test(r.id) ? r.id : null;
    const createdAt = text(r?.createdAt);
    if (!id || !createdAt || !Number.isFinite(Date.parse(createdAt))) {
      skipped++;
      continue;
    }
    const dialer = Array.isArray(r.dialer) ? (r.dialer as Record<string, unknown>[]) : [];
    leads.push({
      id,
      name: text(r.name),
      phone: text(r.phone, MAX_PHONE),
      email: text(r.email),
      createdAt: new Date(createdAt).toISOString(),
      lists: unique(dialer.map((p) => text(p?.list))),
      campaigns: unique(dialer.map((p) => text(p?.campaign))),
    });
  }
  return { leads, morePages: a.morePages === true, skipped };
}

export function snapshotOf(d: DialerLead): DialerSnapshot {
  return { name: d.name, phone: d.phone, email: d.email, lists: d.lists, campaigns: d.campaigns };
}

/** Last 10 digits: how the CRM matches a phone (crm_contacts.phone10). */
export function phone10(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? d : null;
}

/** A US number the way the CRM writes it, (863) 206-2160; anything else as the dialer sent it. */
export function formatPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  const us = d.length === 11 && d.startsWith("1") ? d.slice(1) : d.length === 10 && !phone.trim().startsWith("+") ? d : null;
  return us ? `(${us.slice(0, 3)}) ${us.slice(3, 6)}-${us.slice(6)}` : phone.trim();
}

type SourceFields = Pick<Lead, "source" | "channel" | "funnelType" | "leadMagnet" | "isWebinar" | "sourceDetail" | "campaignName">;

/** Where a lead came in, read from the names of its dial lists and their campaigns. */
export function sourceFields(lists: string[], campaigns: string[]): SourceFields {
  const words = [...lists, ...campaigns].join(" ").toLowerCase();
  const webinar = /webinar/.test(words);
  const resource = !webinar && /resource|lead[\s-]?magnet/.test(words);
  return {
    source: /organic/.test(words) ? "organic" : "facebook",
    channel: /organic/.test(words) ? "organic" : "paid",
    funnelType: webinar ? "webinar" : resource ? "resource" : "offer",
    leadMagnet: resource,
    isWebinar: webinar,
    sourceDetail: lists.length ? lists.join(", ") : undefined,
    campaignName: campaigns.join(", "),
  };
}

function nameOf(d: Pick<DialerLead, "name" | "phone">): string {
  return d.name ?? (d.phone ? formatPhone(d.phone) : "Unknown lead");
}

/** A new CRM lead and its contact, as the team first sees them. */
export function newRecords(d: DialerLead): { lead: Lead; contact: Contact } {
  const fields = sourceFields(d.lists, d.campaigns);
  const lead: Lead = {
    id: leadIdFor(d.id),
    name: nameOf(d),
    status: "Potential",
    owner: "",
    setter: "",
    closer: "",
    ...fields,
    adSetName: "",
    adName: "",
    serviceInterested: "",
    lostReason: "",
    address: "",
    url: "",
    description: "",
    createdAt: d.createdAt,
    lostFromHot: false,
    files: [],
  };
  if (lead.sourceDetail === undefined) delete lead.sourceDetail;
  const contact: Contact = {
    id: contactIdFor(d.id),
    leadId: lead.id,
    name: lead.name,
    email: d.email ?? "",
    phone: d.phone ? formatPhone(d.phone) : "",
    title: "",
  };
  return { lead, contact };
}

/**
 * What a later run writes: only the dialer fields whose dialer value changed
 * since `before` (and isn't empty now). Where the lead came in is set from the
 * first dial lists it lands on, so a lead first seen before the dialer put it
 * on a list gets its source a minute later; moving between lists after that
 * changes nothing here.
 */
export function dialerChanges(before: DialerSnapshot, now: DialerSnapshot): { lead: Partial<Lead>; contact: Partial<Contact> } {
  const lead: Partial<Lead> = {};
  const contact: Partial<Contact> = {};
  if (now.name && now.name !== before.name) lead.name = contact.name = now.name;
  if (now.phone && now.phone !== before.phone) contact.phone = formatPhone(now.phone);
  if (now.email && now.email !== before.email) contact.email = now.email;
  if (before.lists.length === 0 && now.lists.length > 0) Object.assign(lead, sourceFields(now.lists, now.campaigns));
  return { lead, contact };
}

export function sameSnapshot(a: DialerSnapshot, b: DialerSnapshot): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The top-right card for a lead the CRM has just seen, or null when it came in too long ago. */
export function newLeadCard(lead: Lead, dialerLeadId: string, now: Date): Notification | null {
  const age = now.getTime() - Date.parse(lead.createdAt);
  // A minute of grace for the two clocks disagreeing.
  if (!(age <= CARD_WINDOW_MS && age >= -60_000)) return null;
  const optIn = lead.funnelType === "resource";
  const kind = optIn ? "new-opt-in" : "new-lead";
  const funnel = { offer: "Offer", resource: "Resource", webinar: "Webinar", dmSetter: "DM Setter" }[lead.funnelType];
  return {
    id: `gf-ntf-${kind}-${dialerLeadId}`,
    kind,
    at: now.toISOString(),
    leadId: lead.id,
    title: `New ${funnel} ${optIn ? "Opt-In" : "Lead"}: ${lead.name}`,
  };
}

/** On a new lead whose phone a contact made in the CRM already has. */
export const POSSIBLE_DUPLICATE = "Possible duplicate: another lead in the CRM has this phone number.";

/** A dialer lead the sync has seen before. */
export interface SeenLead {
  /** The CRM lead it maps to: `gf-lead-<id>`, or the sync's earlier lead with the same phone. */
  leadId: string;
  synced: DialerSnapshot;
}

export interface SyncPlan {
  /** New leads and contacts (added only if no record has the id yet). */
  leads: Lead[];
  contacts: Contact[];
  /** Cards for the new leads: kept only for leads this run really added. */
  cards: Notification[];
  /** Dialer fields to merge into existing records. */
  leadChanges: { id: string; changes: Partial<Lead> }[];
  contactChanges: { id: string; changes: Partial<Contact> }[];
  /** Rows for crm_dialer_leads: every new dialer lead, and every snapshot that changed. */
  seen: { dialerLeadId: string; leadId: string; synced: DialerSnapshot; createdAt: string }[];
  /** Dialer leads with the phone of a lead the sync made earlier: no second lead is made. */
  duplicates: { dialerLeadId: string; leadId: string }[];
}

/**
 * What one run does with the dialer leads it read.
 *
 * - A dialer lead seen before: its dialer fields that changed are merged in.
 * - A new dialer lead with the phone of a lead this sync made for an earlier
 *   dialer lead: one person, one lead. It is linked to that lead and nothing
 *   is added. Only the sync's own leads count (`phoneOwners`, from
 *   crm_dialer_leads, which only the server writes): a contact anyone on the
 *   team saved must not be able to catch a lead before it arrives.
 * - Any other new one: a lead and contact are added, and, when `cards` is on and
 *   it came in within the last 10 minutes, a New Lead (or New Opt-In) card. If
 *   its phone is already on a contact made in the CRM, its description says it
 *   may be a duplicate, for the team to check.
 *
 * Leads are handled oldest first, so of two new dialer leads with the same
 * phone the older one becomes the CRM lead.
 */
export function planSync(input: {
  leads: DialerLead[];
  seen: Map<string, SeenLead>;
  /** phone10 → the lead the sync made for an earlier dialer lead with that phone (still in the CRM). */
  phoneOwners: Map<string, string>;
  /** Phones (last 10 digits) on any CRM contact. */
  phonesInCrm: Set<string>;
  cards: boolean;
  now: Date;
}): SyncPlan {
  const plan: SyncPlan = { leads: [], contacts: [], cards: [], leadChanges: [], contactChanges: [], seen: [], duplicates: [] };
  const owners = new Map(input.phoneOwners);
  const done = new Set<string>();
  const oldestFirst = [...input.leads].sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt) || a.id.localeCompare(b.id));

  for (const d of oldestFirst) {
    if (done.has(d.id)) continue;
    done.add(d.id);
    const snapshot = snapshotOf(d);
    const seen = input.seen.get(d.id);

    if (seen) {
      if (sameSnapshot(seen.synced, snapshot)) continue;
      plan.seen.push({ dialerLeadId: d.id, leadId: seen.leadId, synced: snapshot, createdAt: d.createdAt });
      // A duplicate's own details don't overwrite the lead it was linked to.
      if (seen.leadId !== leadIdFor(d.id)) continue;
      const { lead, contact } = dialerChanges(seen.synced, snapshot);
      if (Object.keys(lead).length) plan.leadChanges.push({ id: seen.leadId, changes: lead });
      if (Object.keys(contact).length) plan.contactChanges.push({ id: contactIdFor(d.id), changes: contact });
      continue;
    }

    const p10 = phone10(d.phone);
    const owner = p10 ? owners.get(p10) : undefined;
    if (owner && owner !== leadIdFor(d.id)) {
      plan.duplicates.push({ dialerLeadId: d.id, leadId: owner });
      plan.seen.push({ dialerLeadId: d.id, leadId: owner, synced: snapshot, createdAt: d.createdAt });
      continue;
    }

    const { lead, contact } = newRecords(d);
    if (p10 && input.phonesInCrm.has(p10)) lead.description = POSSIBLE_DUPLICATE;
    plan.leads.push(lead);
    plan.contacts.push(contact);
    plan.seen.push({ dialerLeadId: d.id, leadId: lead.id, synced: snapshot, createdAt: d.createdAt });
    if (p10) owners.set(p10, lead.id);
    const card = input.cards ? newLeadCard(lead, d.id, input.now) : null;
    if (card) plan.cards.push(card);
  }
  return plan;
}

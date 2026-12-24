/**
 * What the Close mirror writes, with no network or database
 * (server/closeSync.ts does the reading and writing).
 *
 * The same rules as the import of 22 December (`.agents/close-import/convert.py`):
 * Close's 12 lead statuses become the CRM's 4, test leads and our own staff are
 * left out, and people are spelled one way.
 *
 * Who wins: a field is written only when Close's value changed since the last
 * time it was read, so an edit made in the CRM stays until Close itself changes
 * that field. An empty field in Close never empties the CRM's. Do Not Call is
 * only ever added.
 *
 * The lead's `close` copy is the exception: it holds Close's raw values, which
 * the CRM never edits, so it is refreshed on every read (plan §5.3).
 */

import type { CloseCopy, CloseValue, Contact, Lead, LeadStatus, Opportunity, OppStatus } from "../src/types.js";
import { formatPhone, phone10 } from "./leadSyncMap.js";

export interface CloseContact {
  id: string;
  name: string | null;
  title: string | null;
  emails: { email: string }[];
  phones: { phone: string }[];
}
export interface CloseOpportunity {
  id: string;
  status_label: string;
  status_type: string;
  value: number | null;
  date_won: string | null;
  date_updated: string;
  user_name: string | null;
  pipeline_name?: string | null;
}
export interface CloseLead {
  id: string;
  name: string | null;
  display_name: string | null;
  description: string | null;
  status_label: string;
  date_created: string;
  date_updated: string;
  contacts: CloseContact[];
  opportunities: CloseOpportunity[];
  custom: Record<string, unknown>;
}

/** The CRM fields Close can change. */
export const MIRRORED = [
  "name", "status", "owner", "closer", "campaignName", "adSetName", "adName", "serviceInterested", "lostReason", "description",
] as const;
export type MirroredField = (typeof MIRRORED)[number];

export interface CloseSnapshot {
  fields: Record<MirroredField, string>;
  dnc: boolean;
  emails: string[];
  phones: string[];
  /** Close opportunity id → its stage. */
  deals: Record<string, string>;
  /** Close's raw values (snapshots saved before plan §5.3 have none). */
  close?: CloseCopy;
}

// The database refuses a NUL in JSON and half a surrogate pair.
const CONTROL = /[\u0000-\u001f\u007f]+/g;
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
export function clean(value: unknown, max = 300): string {
  if (value === null || value === undefined) return "";
  const s = (Array.isArray(value) ? value.join(", ") : String(value)).replace(CONTROL, " ").replace(LONE_SURROGATE, "\uFFFD").trim();
  return Array.from(s).slice(0, max).join("").trim();
}

const STATUS: Record<string, LeadStatus> = {
  Potential: "Potential",
  Qualified: "Qualified",
  Customer: "Qualified",
  Showed: "Qualified",
  Cancelled: "Qualified",
  "Call Booked": "Qualified",
  Rescheduling: "Qualified",
  "Bad Fit / Not Interested": "Bad Fit",
  DNC: "Unqualified",
  "Not Qualified / Money": "Unqualified",
  "Not financially qualified": "Unqualified",
  "Bad Number": "Unqualified",
};

const PEOPLE: Record<string, string> = {
  julian: "Julian Santing", raff: "Raff Talbot", "raff t.": "Raff Talbot", "damola.osibona": "Damola Osibona", daniel: "Daniel Rufli",
  orlando: "Orlando Ncubè", harvir: "Harry Mundi", "harvir mundi": "Harry Mundi", harry: "Harry Mundi", isabella: "Isabella Nicholson",
  raul: "Raul Nau", "daniel.graham": "Daniel Graham", "drew.shaw": "Drew Shaw", junior: "Junior Samuels", jesse: "Jesse Scotto", peter: "Peter Bennett",
};
const NOBODY = new Set(["test closer", "zz-setter", "saleskick admin", "help licenseandscale", "sales kick", "tech ops"]);

/** One spelling per person. `users`: Close user id → name, for fields that hold a user. */
export function person(value: unknown, users: ReadonlyMap<string, string>): string {
  const raw = clean(value, 80);
  const s = raw.startsWith("user_") ? (users.get(raw) ?? "") : raw;
  if (!s || NOBODY.has(s.toLowerCase())) return "";
  return PEOPLE[s.toLowerCase().split("@")[0]!] ?? (s.includes("@") ? "" : s);
}

const EMAIL = /^[\w.+'-]+@[\w-]+(?:\.[\w-]+)+$/;
const STAFF = /@(?:[\w-]+\.)?licenseandscale\.com$|@gofunnel\.ai$/;
const TEST_NAME = /\b(?:zz\w*|test|testing|tester|asdf\w*|sadasd\w*)\b/i;
const TEST_EMAIL = /(^|[+._-])(zz)?test\d*([+._-]|@)|@(test|example)\./;

const unique = (values: string[]) => [...new Set(values)];
const contactEmails = (c: CloseContact) =>
  unique((c.emails ?? []).map((e) => clean(e.email, 200).toLowerCase()).filter((e) => EMAIL.test(e)));
const contactPhones = (c: CloseContact) =>
  unique(
    (c.phones ?? [])
      .map((p) => clean(p.phone, 40).replace(/\D/g, ""))
      .filter((d) => d.length >= 8 && d.length <= 15 && new Set(d.slice(-7)).size > 1),
  );
const showPhone = (digits: string) => formatPhone(`+${digits}`);
/** Two ways of writing one number are the same number. */
const phoneKey = (phone: string) => phone10(phone) ?? phone.replace(/\D/g, "");

const tagsOf = (l: CloseLead) => clean(l.custom["Tags"], 2000).toLowerCase().split(/[;,]/).map((t) => t.trim());

export function isDnc(l: CloseLead): boolean {
  return (
    l.status_label === "DNC" ||
    ["DQ - DNC", "Do Not Call"].includes(clean(l.custom["Last Dialer.io Disposition"])) ||
    tagsOf(l).some((t) => t === "dnc" || t === "do not call")
  );
}

/** Why a Close lead doesn't belong in the CRM, or null. A lead with no email or phone yet can come in later. */
export function leftOut(l: CloseLead): string | null {
  const emails = unique(l.contacts.flatMap(contactEmails));
  const phones = unique(l.contacts.flatMap(contactPhones));
  if (!emails.length && !phones.length) return "no email or phone";
  if (isDnc(l) && phones.length) return null;
  if (l.status_label === "Customer" || l.opportunities.some((o) => o.status_type === "won")) return null;
  if (clean(l.custom["Fake Lead"]) === "Yes") return "marked fake";
  if (/fake|test \/ junk/i.test(clean(l.custom["Lost Reason"]))) return "marked fake";
  if (emails.length && emails.every((e) => STAFF.test(e))) return "staff";
  if (TEST_NAME.test(l.display_name ?? "") || emails.some((e) => TEST_EMAIL.test(e))) return "test";
  return null;
}

/**
 * Close custom fields the copy keeps, read by name like every other field here
 * (the lead's `custom`). Their Close ids, for the Close export and API filters:
 * Source cf_00k8X8WSbXtI05Uf5kGTRPSbtjuj8QQNMJvL9Zpxe3g,
 * Campaign Name cf_sClgV5E7p1IxcPlyJZiQWrA1dmlQjv6d4hUem4c5h1e,
 * SK - Campaign Name cf_HFuMlimGiy8EOljgcCMaWSkZlgvysMuMtUAGLxMDvUo,
 * Funnels Entered cf_tMGmso3vHyMipvMC7gHGyBZsG9APye7i6HDb8pMBx2M,
 * Current Funnel cf_pf573NifWbYcagwYWLv4PrROlOumeki9Y6OL611glpE,
 * Tags cf_d3vy5h0FF7uZdrXIrBmR48LpRtRDTuArHJEr7De6cDQ,
 * Webinar Evergreen Pipeline (Amplivert) cf_dX9dKdzSivlA8Ce1etWJfFYVyFWdjUB4HTTFnriUyc2,
 * Webinar Date (Amplivert) cf_1dUAT3wbD9qIdQ2eZe8sQaTmuGwqDYJZW7dZ81eAVlO,
 * Current Webinar cf_7PGvk0f461wd3sojpjtRK8Tsv1HLaXn7EbGQuN4VyD5.
 */
export const CLOSE_COPY_FIELDS = {
  source: "Source",
  campaignName: "Campaign Name",
  skCampaignName: "SK - Campaign Name",
  funnelsEntered: "Funnels Entered",
  currentFunnel: "Current Funnel",
  tags: "Tags",
  webinarPipeline: "Webinar Evergreen Pipeline (Amplivert)",
  webinarDate: "Webinar Date (Amplivert)",
  currentWebinar: "Current Webinar",
} as const;

/** A value as Close has it: a list stays a list, and nothing is cut short but runaway text. */
function rawValue(value: unknown): CloseValue {
  if (Array.isArray(value)) return value.map((v) => clean(v, 500)).filter(Boolean);
  return clean(value, 2000);
}

/** Close's raw values for the list engine (plan §5.3). */
export function closeCopyOf(l: CloseLead): CloseCopy {
  const custom = Object.fromEntries(
    Object.entries(CLOSE_COPY_FIELDS).map(([key, name]) => [key, rawValue(l.custom[name])]),
  ) as Record<keyof typeof CLOSE_COPY_FIELDS, CloseValue>;
  return {
    id: l.id,
    ...custom,
    status: clean(l.status_label, 120),
    deals: l.opportunities.map((o) => ({
      id: o.id,
      status: clean(o.status_label, 120),
      type: clean(o.status_type, 40),
      pipeline: clean(o.pipeline_name, 120),
      updatedAt: clean(o.date_updated, 40),
    })),
  };
}

/** The same value, whatever order the database gave the keys back in. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical((value as Record<string, unknown>)[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null);
}
export const sameCopy = (a: CloseCopy | undefined, b: CloseCopy | undefined) => canonical(a) === canonical(b);

export function snapshotOf(l: CloseLead, users: ReadonlyMap<string, string>): CloseSnapshot {
  const cf = (k: string, max?: number) => clean(l.custom[k], max);
  const lost = cf("Lost Reason", 121).replace(/^\W+/, "").slice(0, 120);
  const noMoney = l.status_label === "Not Qualified / Money" || l.status_label === "Not financially qualified";
  const name = clean(l.name, 120);
  return {
    fields: {
      name: /\p{L}/u.test(name) && !name.includes("@") ? name : "",
      status: STATUS[l.status_label] ?? "",
      owner: l.opportunities.map((o) => person(o.user_name, users)).find(Boolean) ?? "",
      closer: ["Assigned Closer", "SK - Sales Person", "Closer"].map((k) => person(l.custom[k], users)).find(Boolean) ?? "",
      campaignName: cf("Campaign Name") || cf("SK - Campaign Name"),
      adSetName: cf("Ad Set Name"),
      adName: cf("Ad Name"),
      serviceInterested: cf("Service Interested"),
      lostReason: lost || (noMoney ? "No budget" : ""),
      description: clean(l.description, 3000),
    },
    dnc: isDnc(l),
    emails: unique(l.contacts.flatMap(contactEmails)).filter((e) => !STAFF.test(e)),
    phones: unique(l.contacts.flatMap(contactPhones)),
    deals: Object.fromEntries(l.opportunities.map((o) => [o.id, o.status_label])),
    close: closeCopyOf(l),
  };
}

/**
 * The fields to write on a CRM lead that is already there.
 *
 * - Read before (`before`): what changed in Close since.
 * - First time, and the lead was imported from this Close lead: what differs
 *   from the import, unless someone changed that field in the CRM (`original`
 *   is the lead as it was imported).
 * - First time, and it is another lead of the same person: only fields the CRM
 *   has empty.
 */
export function leadChanges(lead: Lead, now: CloseSnapshot, before: CloseSnapshot | null, original: Lead | null): Partial<Lead> {
  const changes: Record<string, unknown> = {};
  for (const field of MIRRORED) {
    const value = now.fields[field];
    if (!value || value === lead[field]) continue;
    const take = before ? value !== before.fields[field] : original ? (original[field] ?? "") === (lead[field] ?? "") : !lead[field];
    if (take) changes[field] = value;
  }
  if (now.dnc && !lead.dnc && !before?.dnc) changes.dnc = true;
  // Close's raw values: Close owns them, so they follow Close on every read.
  if (now.close && !sameCopy(now.close, lead.close)) changes.close = now.close;
  return changes as Partial<Lead>;
}

/** Emails and phones that are new in Close: they fill a gap on a contact with that name, or come in as a contact of their own. */
export function contactChanges(
  l: CloseLead,
  leadId: string,
  have: readonly Contact[],
  before: CloseSnapshot | null,
): { added: Contact[]; filled: { id: string; changes: Partial<Contact> }[] } {
  const emails = new Set([...have.map((c) => (c.email ?? "").toLowerCase()), ...(before?.emails ?? [])]);
  const phones = new Set([...have.map((c) => phoneKey(c.phone ?? "")), ...(before?.phones ?? []).map(phoneKey)]);
  const added: Contact[] = [];
  const filled: { id: string; changes: Partial<Contact> }[] = [];
  for (const c of l.contacts) {
    const all = contactEmails(c);
    if (all.length && all.every((e) => STAFF.test(e))) continue;
    const newEmails = all.filter((e) => !STAFF.test(e) && !emails.has(e));
    const newPhones = contactPhones(c).filter((p) => !phones.has(phoneKey(p)));
    newEmails.forEach((e) => emails.add(e));
    newPhones.forEach((p) => phones.add(phoneKey(p)));
    const name = clean(c.name, 120) || clean(l.display_name, 120);
    const same = have.find((h) => h.name.trim().toLowerCase() === name.toLowerCase());
    const gap: Partial<Contact> = {};
    if (same && !same.email && newEmails.length) gap.email = newEmails.shift()!;
    if (same && !same.phone && newPhones.length) gap.phone = showPhone(newPhones.shift()!);
    if (same && Object.keys(gap).length) filled.push({ id: same.id, changes: gap });
    for (let n = 0; n < Math.max(newEmails.length, newPhones.length); n++) {
      const phone = newPhones[n];
      added.push({
        id: `close-${c.id}-${phone ?? newEmails[n]!}`.slice(0, 200),
        leadId,
        name: name || newEmails[n] || (phone ? showPhone(phone) : ""),
        email: newEmails[n] ?? "",
        phone: phone ? showPhone(phone) : "",
        title: n === 0 ? clean(c.title, 120) : "Other phone or email",
      });
    }
  }
  return { added, filled };
}

/** Where a lead came from, read from Close's source fields the way the import did. */
export function sourceOf(l: CloseLead): Pick<Lead, "source" | "channel" | "funnelType" | "leadMagnet" | "isWebinar"> & { sourceDetail?: string } {
  const cf = (k: string) => {
    const v = clean(l.custom[k]);
    return ["none", "unknown", "not provided", "utm-source"].includes(v.toLowerCase()) ? "" : v;
  };
  const raw = cf("Source");
  const t = raw.toLowerCase();
  const touch = (cf("First Touch") || cf("Last Touch")).toLowerCase();
  const camp = ["Campaign Name", "SK - Campaign Name", "Current Funnel", "Funnels Entered", "Webinar Traffic Source (Amplivert)"].map(cf).join(" ").toLowerCase();
  const tags = tagsOf(l);
  const webinar = /webinar|workshop/.test(`${t} ${touch} ${camp}`);
  const magnet = !webinar && (/lead[ -]magnet|free course|roadmap|opt-?in/.test(`${t} ${camp}`) || tags.includes("free course lead"));
  const dm = t.includes("dm setter");
  const paid = dm || /organic|bio\b/.test(t)
    ? false
    : /\bads?\b|^(fb|ig|an|meta|facebook)\b/.test(t) || touch.includes("(paid)")
      ? true
      : touch.includes("(organic)")
        ? false
        : /\bpaid\b/.test(camp)
          ? true
          : !camp.includes("organic") && tags.some((x) => x === "facebook ads" || x === "paid ads");
  const where = `${t} ${touch}`;
  const source: Lead["source"] = dm
    ? "dmSetter"
    : t.includes("referr") || tags.includes("referral")
      ? "referral"
      : t === "li" || t === "linkedin" || touch.includes("linkedin")
        ? "linkedin"
        : t === "x" || t === "twitter"
          ? "twitter"
          : /youtube|^yt/.test(where)
            ? "youtube"
            : /instagram|^ig\b|ig_bio/.test(where)
              ? "instagram"
              : paid || where.includes("facebook")
                ? "facebook"
                : "organic";
  return {
    source,
    channel: paid ? "paid" : "organic",
    funnelType: dm ? "dmSetter" : webinar ? "webinar" : magnet ? "resource" : "offer",
    leadMagnet: magnet,
    isWebinar: webinar,
    ...(raw ? { sourceDetail: raw.slice(0, 120) } : {}),
  };
}

export const closeLeadId = (closeId: string) => `close-${closeId}`;

/** A lead that is only in Close, as the CRM first shows it. */
export function newLead(l: CloseLead, now: CloseSnapshot): { lead: Lead; contacts: Contact[] } {
  const id = closeLeadId(l.id);
  const { added: contacts } = contactChanges(l, id, [], null);
  const f = now.fields;
  const lead: Lead = {
    id,
    ...f,
    name: f.name || contacts[0]?.name || contacts[0]?.email || contacts[0]?.phone || "Unknown lead",
    status: (f.status || "Potential") as LeadStatus,
    setter: "",
    ...sourceOf(l),
    address: "",
    url: "",
    createdAt: new Date(l.date_created).toISOString(),
    lostFromHot: false,
    files: [],
  };
  const resource = clean(l.custom["Content Piece"], 120);
  if (lead.leadMagnet && resource) lead.optInResource = resource;
  const answers = Object.entries(l.custom)
    .filter(([k, v]) => /^SK - \(/.test(k) && clean(v))
    .map(([k, v]) => ({ label: clean(k.replace(/^SK - \([^)]*\)\s*/, "").replace(/^[" ]+|[" ]+$/g, ""), 200), value: clean(v, 500) }));
  if (answers.length) lead.optInFields = answers;
  if (now.dnc) lead.dnc = true;
  if (now.close) lead.close = now.close;
  return { lead, contacts };
}

const words = (s: string) => new Set((s.toLowerCase().match(/\p{L}{3,}/gu) ?? []));

/** The CRM lead a new Close lead is: same email, or same phone and a name in common. */
export function sameLead(l: CloseLead, now: CloseSnapshot, candidates: readonly Contact[]): string | null {
  const byEmail = candidates.find((c) => c.email && now.emails.includes(c.email.toLowerCase()));
  if (byEmail) return byEmail.leadId;
  const phones = new Set(now.phones.map(phoneKey));
  const mine = words([l.display_name, ...l.contacts.map((c) => c.name)].join(" "));
  return candidates.find((c) => c.phone && phones.has(phoneKey(c.phone)) && [...words(c.name)].some((w) => mine.has(w)))?.leadId ?? null;
}

const STAGE_RESULT: Record<string, OppStatus> = {
  "Demo Completed": "Demo Completed",
  "Demo Not Completed": "No Show",
  "Demo Cancelled": "Cancelled",
  Lost: "Lost",
};
const DAY_MS = 24 * 3600_000;

/**
 * What Close's deals change on the lead's sets.
 *
 * - Won: the call that won it (that day's, or the last one in the month before)
 *   becomes Won with the deal's value; with no such call, a Won set is added. A
 *   deal the CRM already has as Won is left alone.
 * - Demo Completed / Not Completed / Cancelled / Lost: the last past call still marked Demo
 *   Booked gets that result, if the deal moved after the call. A set the team
 *   has already closed is never changed.
 */
export function setChanges(
  l: CloseLead,
  leadId: string,
  sets: readonly Opportunity[],
  before: CloseSnapshot | null,
  now: Date,
): { added: Opportunity[]; changed: { id: string; changes: Partial<Opportunity> }[] } {
  const added: Opportunity[] = [];
  const changed: { id: string; changes: Partial<Opportunity> }[] = [];
  const newestFirst = [...sets].sort((a, b) => Date.parse(b.demoAt) - Date.parse(a.demoAt));
  const used = new Set<string>();

  const won = l.opportunities.filter((o) => o.status_type === "won");
  // Without a snapshot, deals the CRM already counts as Won are the oldest ones.
  const known = sets.filter((s) => s.status === "Won").length;
  const fresh = before
    ? won.filter((o) => before.deals[o.id] !== o.status_label)
    : [...won].sort((a, b) => (a.date_won ?? "").localeCompare(b.date_won ?? "")).slice(known);
  for (const deal of fresh) {
    const id = `close-${deal.id}`;
    if (sets.some((s) => s.id === id)) continue;
    const at = deal.date_won ? Date.parse(`${deal.date_won.slice(0, 10)}T17:00:00Z`) : Date.parse(deal.date_updated);
    // The team marked it Won in the CRM first: that is this deal.
    if (before && sets.some((s) => s.status === "Won" && Math.abs(Date.parse(s.demoAt) - at) < 30 * DAY_MS)) continue;
    // Close's deal values are in cents.
    const value = (deal.value ?? 0) / 100;
    const call = newestFirst.find((s) => {
      const demo = Date.parse(s.demoAt);
      return (s.status === "Demo Booked" || s.status === "Demo Completed") && !used.has(s.id) && demo < at + DAY_MS && demo > at - 30 * DAY_MS;
    });
    if (call) {
      used.add(call.id);
      changed.push({ id: call.id, changes: { status: "Won", confidence: 100, ...(value ? { value } : {}) } });
    } else {
      const iso = new Date(Math.min(at, now.getTime())).toISOString();
      added.push({ id, leadId, contactId: "", status: "Won", confidence: 100, value, note: "From Close", setAt: iso, demoAt: iso });
    }
  }

  const past = newestFirst.find((s) => Date.parse(s.demoAt) < now.getTime());
  const moved = l.opportunities.find(
    (o) =>
      STAGE_RESULT[o.status_label] &&
      (!before || before.deals[o.id] !== o.status_label) &&
      past &&
      Date.parse(o.date_updated) > Date.parse(past.demoAt),
  );
  if (past && moved && past.status === "Demo Booked" && !used.has(past.id)) {
    const status = moved.status_label === "Demo Not Completed" && l.status_label === "Cancelled" ? "Cancelled" : STAGE_RESULT[moved.status_label]!;
    changed.push({ id: past.id, changes: { status } });
  }
  return { added, changed };
}

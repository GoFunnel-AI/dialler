/**
 * Calendly, the pure part: which events are sales calls, how a Calendly
 * person maps to a CRM one, and the records a booking becomes. Used by
 * ./calendly.ts and ./calendlySync.ts; tested in ./calendlyPlan.test.ts.
 */

import type { Activity, BookedVia, Contact, Lead, Opportunity, Source } from "../src/types.js";

export interface CalendlyEvent {
  uri: string;
  name: string;
  status: string;
  start_time: string;
  updated_at: string;
  event_memberships: { user_name?: string | null }[];
}

export interface CalendlyInvitee {
  uri: string;
  name: string;
  email: string;
  status: string;
  rescheduled: boolean;
  old_invitee: string | null;
  created_at: string;
  text_reminder_number: string | null;
  questions_and_answers: { question: string; answer: string }[];
  tracking?: { utm_source?: string | null } | null;
  cancellation?: { reason?: string | null } | null;
}

/** The id at the end of a Calendly address. */
export function calendlyId(uri: string): string {
  return uri.split("/").pop() ?? "";
}

/** Sales calls come into the CRM; check-ins, onboarding, interviews and test events don't. */
export function isSalesCall(name: string): boolean {
  if (/^\W*zz\s*test/i.test(name)) return false;
  return /\b(strategy|systems|launch|advisory) call\b/i.test(name);
}

/** The closer's own event, used when a setter picks that closer. */
export function isCloserEvent(event: { name: string; active: boolean; pooling_type: string | null }): boolean {
  return event.active && !event.pooling_type && /^\s*dm setter\b/i.test(event.name);
}

/** "+18475550123" from what was typed, or null. Ten digits are a US/Canada number. */
export function toE164(raw: string): string | null {
  const digits = raw.replace(/\D+/g, "");
  if (raw.trim().startsWith("+")) return /^[1-9]\d{7,14}$/.test(digits) ? `+${digits}` : null;
  if (/^[2-9]\d{9}$/.test(digits)) return `+1${digits}`;
  if (/^1[2-9]\d{9}$/.test(digits)) return `+${digits}`;
  return null;
}

const plain = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").trim().toLowerCase();

/** The name the CRM uses for a Calendly person: "Raff T." is "Raff Talbot". */
export function crmPersonName(calendlyName: string, crmNames: readonly string[]): string {
  const name = calendlyName.trim();
  const same = crmNames.find((n) => plain(n) === plain(name));
  if (same) return same;
  const short = /^(\S+)\s+(\p{L})\.?$/u.exec(name);
  if (!short) return name;
  const matches = crmNames.filter((n) => {
    const parts = plain(n).split(/\s+/);
    return parts.length > 1 && parts[0] === plain(short[1]!) && parts[parts.length - 1]!.startsWith(plain(short[2]!));
  });
  return matches.length === 1 ? matches[0]! : name;
}

export function inviteePhone(invitee: CalendlyInvitee): string {
  if (invitee.text_reminder_number) return invitee.text_reminder_number;
  return invitee.questions_and_answers.find((q) => /phone number/i.test(q.question))?.answer ?? "";
}

/** The contact this booking belongs to: email and phone both match, then email, then phone; newest lead first. */
export function pickContact(
  contacts: readonly (Contact & { leadCreatedAt: string })[],
  email: string,
  phone10: string,
): Contact | null {
  const score = (c: Contact) =>
    ((c.email ?? "").trim().toLowerCase() === email.trim().toLowerCase() ? 2 : 0) +
    (phone10.length === 10 && (c.phone ?? "").replace(/\D/g, "").slice(-10) === phone10 ? 1 : 0);
  return (
    [...contacts]
      .filter((c) => score(c) > 0)
      .sort((a, b) => score(b) - score(a) || b.leadCreatedAt.localeCompare(a.leadCreatedAt))[0] ?? null
  );
}

/** The lead's set at this exact time, if it has one: the booking is already in the CRM. */
export function setAtTime(sets: readonly Opportunity[], startTime: string): Opportunity | null {
  const at = Date.parse(startTime);
  return sets.find((o) => Math.abs(Date.parse(o.demoAt) - at) < 60_000) ?? null;
}

const SOURCE_BY_UTM = new Map<string, Source>([
  ["ig", "instagram"],
  ["instagram", "instagram"],
  ["fb", "facebook"],
  ["facebook", "facebook"],
  ["yt", "youtube"],
  ["youtube", "youtube"],
  ["linkedin", "linkedin"],
  ["x", "twitter"],
  ["twitter", "twitter"],
]);

/** Someone who booked in Calendly and isn't in the CRM yet. */
export function newLead(event: CalendlyEvent, invitee: CalendlyInvitee, closer: string): { lead: Lead; contact: Contact } {
  const id = calendlyId(invitee.uri);
  const name = invitee.name.trim() || invitee.email;
  const lead: Lead = {
    id: `cal-lead-${id}`,
    name,
    status: "Potential",
    owner: "",
    setter: "",
    closer,
    source: SOURCE_BY_UTM.get((invitee.tracking?.utm_source ?? "").trim().toLowerCase()) ?? "organic",
    campaignName: "",
    adSetName: "",
    adName: "",
    serviceInterested: "",
    lostReason: "",
    address: "",
    url: "",
    description: "",
    createdAt: new Date(invitee.created_at).toISOString(),
    leadMagnet: false,
    lostFromHot: false,
    files: [],
    funnelType: "offer",
    channel: /\[[^\]]*\b(paid|fb)\b[^\]]*\]/i.test(event.name) ? "paid" : "organic",
    sourceDetail: "Calendly",
  };
  const contact: Contact = {
    id: `cal-contact-${id}`,
    leadId: lead.id,
    name,
    email: invitee.email,
    phone: inviteePhone(invitee),
    title: "",
  };
  return { lead, contact };
}

/**
 * The set for a new Calendly booking. A booking a setter made in the CRM
 * (`via`) is confirmed; a moved one keeps what the old set said (`moved`); one
 * the lead made on a page is Direct and waits for a setter to confirm it.
 */
export function newSet(
  event: CalendlyEvent,
  invitee: CalendlyInvitee,
  who: { leadId: string; contactId: string },
  from: { via?: string; moved?: Opportunity; closer?: string },
): Opportunity {
  const { via, moved, closer } = from;
  const confirmed = moved ? moved.confirmed ?? true : !!via;
  return {
    id: `cal-${calendlyId(invitee.uri)}`,
    leadId: who.leadId,
    contactId: who.contactId,
    status: "Demo Booked",
    confidence: moved?.confidence ?? 40,
    value: moved?.value ?? 0,
    note: moved?.note ?? "",
    setAt: new Date(invitee.created_at).toISOString(),
    demoAt: new Date(event.start_time).toISOString(),
    ...(closer ? { closer } : {}),
    bookedVia: moved?.bookedVia ?? ((via as BookedVia | undefined) || "calendly"),
    confirmed,
    confirmationStatus: confirmed ? "Confirmed" : "Unconfirmed",
  };
}

const when = (iso: string) =>
  `${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso))} ET`;

/** The timeline line for a booking made or called off in Calendly. */
export function timelineEntry(
  event: CalendlyEvent,
  invitee: CalendlyInvitee,
  who: { leadId: string; contactId: string },
  what: "booked" | "moved" | "cancelled",
  closer: string,
): Activity {
  const id = calendlyId(invitee.uri);
  const withCloser = closer ? ` with ${closer}` : "";
  const reason = invitee.cancellation?.reason?.trim();
  const body =
    what === "booked"
      ? `Booked in Calendly${withCloser} · ${when(event.start_time)}`
      : what === "moved"
        ? `Moved their call in Calendly (was ${when(event.start_time)})`
        : `Cancelled their call in Calendly (was ${when(event.start_time)})${reason ? ` · "${reason.slice(0, 300)}"` : ""}`;
  return {
    id: `cal-${what === "booked" ? "booked" : "off"}-${id}`,
    leadId: who.leadId,
    contactId: who.contactId,
    kind: "meeting",
    at: new Date(what === "booked" ? invitee.created_at : event.updated_at).toISOString(),
    user: "Calendly",
    body,
  };
}

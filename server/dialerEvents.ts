/**
 * The dialer's webhooks, turned into CRM records. Pure (no database, no
 * network), so every rule here has a unit test (server/dialerEvents.test.ts).
 * The function that receives the webhooks is api/webhooks/gofunnel.ts; the
 * reads and writes are in server/dialerStore.ts.
 *
 * What the dialer sends (GoFunnel's guide, "Webhooks"):
 * - a POST with `{ id: "evt_…", type, created_at, client_id, test?, data }`;
 * - `X-GoFunnel-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`,
 *   refused when `t` is more than five minutes off;
 * - `call.*` events carry `data.call`, the whole call as it stands at that
 *   moment; `text.*` events carry `data.text`. The same call sends several
 *   events (ended → dispositioned → recording_ready → analyzed), possibly
 *   repeated or out of order.
 *
 * What the CRM keeps:
 * - a call is the activity `gf-call-<callId>`, a text `gf-text-<textId>`
 *   (the id the texts endpoint also logs a sent text under); each later event
 *   updates the same record, and an older event arriving late never undoes a
 *   newer one;
 * - a call the setter already logged through click-to-call is not logged
 *   twice: the dialer's facts are added to the setter's record, and the
 *   setter's outcome and name stay;
 * - someone not in the CRM who calls or texts in becomes a new lead (named
 *   after the dialer's lead, or their number) so they land in the Inbox.
 *   A call or text going OUT to a number the CRM doesn't have is not saved:
 *   those are people on the dialer's lists, which the lead sync brings in.
 */

import { createHmac, timingSafeEqual } from "node:crypto";
import type { Activity, CallMode, Contact, DialerFacts, Lead } from "../src/types.js";
import { usPhone10 } from "./inputs.js";

// ---------------------------------------------------------------------------
// Signature

/** How far the signature's time may be from ours (the dialer's rule: five minutes). */
export const SIGNATURE_TOLERANCE_SEC = 300;

/**
 * True when `header` is the dialer's signature of exactly this body with this
 * secret, made within five minutes of `nowMs`. Constant-time compare; any
 * malformed input is simply false.
 */
export function verifySignature(secret: string, rawBody: string, header: string | null | undefined, nowMs: number): boolean {
  if (!secret || !header) return false;
  let t: string | undefined;
  let v1: string | undefined;
  for (const part of header.split(",")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const key = part.slice(0, i).trim();
    const value = part.slice(i + 1).trim();
    if (key === "t" && t === undefined) t = value;
    else if (key === "v1" && v1 === undefined) v1 = value;
  }
  if (!t || !/^\d{1,12}$/.test(t)) return false;
  // Checked before comparing: timingSafeEqual needs equal byte lengths.
  if (!v1 || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  if (Math.abs(Math.floor(nowMs / 1000) - Number(t)) > SIGNATURE_TOLERANCE_SEC) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest();
  return timingSafeEqual(expected, Buffer.from(v1, "hex"));
}

// ---------------------------------------------------------------------------
// Reading an event

/** The events the CRM subscribes to (the endpoint registration asks for exactly these). */
export const CALL_EVENTS = [
  "call.ended",
  "call.dispositioned",
  "call.recording_ready",
  "call.analyzed",
  "call.outcome_changed",
  "call.inbound_missed",
] as const;
export const TEXT_EVENTS = [
  "text.received",
  "text.sent",
  "text.delivered",
  "text.failed",
  "text.opted_out",
  "text.opted_in",
] as const;
export const HANDLED_EVENTS: readonly string[] = [...CALL_EVENTS, ...TEXT_EVENTS];

/** A call as the CRM reads it from `data.call`. */
export interface CallFacts {
  callId: string;
  direction: "inbound" | "outbound";
  /** The other party's number, last 10 digits; null when withheld or not a US number. */
  phone10: string | null;
  occurredAt: string;
  talkSeconds: number;
  statusCode: string | null;
  outcomeLabel: string | null;
  notes: string | null;
  campaign: string | null;
  /** The dialer campaign and list the call came from (`call.campaign.id`, `call.list.id`); null for click-to-call. */
  campaignId: string | null;
  listId: string | null;
  repName: string | null;
  dialerLeadId: string | null;
  leadName: string | null;
  leadEmail: string | null;
  /** The CRM lead click-to-call sent along (`data: { "CRM lead id": … }`). */
  crmLeadId: string | null;
  recording: boolean;
  analysis: { score: number | null; grade: string | null; summary: string | null } | null;
}

/** A text as the CRM reads it from `data.text`. */
export interface TextFacts {
  textId: string;
  direction: "inbound" | "outbound";
  /** The lead's number (who sent an inbound text, who got an outbound one), last 10 digits. */
  phone10: string | null;
  body: string;
  dialerLeadId: string | null;
  occurredAt: string;
}

interface EventBase {
  eventId: string;
  type: string;
  createdAt: string;
  /** A "Send test" from the dialer's settings: checked, never saved. */
  test: boolean;
}

export type DialerEvent = (EventBase & { kind: "call"; call: CallFacts }) | (EventBase & { kind: "text"; text: TextFacts });

export type ParsedEvent = DialerEvent | { ignored: string } | { error: string };

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const str = (v: unknown, max = 500): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const time = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
/** An id safe to put inside a record id. */
const SAFE_ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const id = (v: unknown): string | null => {
  const s = str(v, 200);
  return s && SAFE_ID.test(s) ? s : null;
};
const direction = (v: unknown): "inbound" | "outbound" | null => (v === "inbound" || v === "outbound" ? v : null);

function readCall(raw: unknown): CallFacts | string {
  const c = obj(raw);
  if (!c) return "data.call is missing";
  const callId = id(c.id);
  if (!callId) return "data.call.id is missing";
  const dir = direction(c.direction);
  if (!dir) return "data.call.direction is not inbound or outbound";
  const occurredAt = time(c.occurred_at);
  if (!occurredAt) return "data.call.occurred_at is not a time";
  const disposition = obj(c.disposition);
  const rep = obj(c.rep);
  const lead = obj(c.lead);
  const fields = obj(lead?.custom_fields);
  const campaign = obj(c.campaign);
  const list = obj(c.list);
  const analysis = obj(c.analysis);
  const name = [str(lead?.first_name, 80), str(lead?.last_name, 80)].filter(Boolean).join(" ");
  return {
    callId,
    direction: dir,
    phone10: usPhone10(c.phone_number) ?? usPhone10(lead?.phone),
    occurredAt,
    talkSeconds: Math.max(0, Math.round(num(c.talk_seconds) ?? 0)),
    statusCode: str(c.status_code, 40)?.toUpperCase() ?? null,
    outcomeLabel: str(disposition?.label, 120),
    notes: str(c.notes, 2000),
    campaign: str(campaign?.name, 200),
    campaignId: id(campaign?.id),
    listId: id(list?.id),
    repName: str(rep?.name, 120),
    dialerLeadId: id(lead?.id),
    leadName: name || null,
    leadEmail: str(lead?.email, 200),
    crmLeadId: str(fields?.["CRM lead id"], 128),
    recording: !!obj(c.recording),
    analysis: analysis
      ? { score: num(analysis.score), grade: str(analysis.grade, 10), summary: str(analysis.summary, 2000) }
      : null,
  };
}

function readText(raw: unknown): TextFacts | string {
  const t = obj(raw);
  if (!t) return "data.text is missing";
  const textId = id(t.id);
  if (!textId) return "data.text.id is missing";
  const dir = direction(t.direction);
  if (!dir) return "data.text.direction is not inbound or outbound";
  const occurredAt = time(t.occurred_at);
  if (!occurredAt) return "data.text.occurred_at is not a time";
  return {
    textId,
    direction: dir,
    phone10: usPhone10(dir === "inbound" ? t.from : t.to),
    body: typeof t.body === "string" ? t.body.slice(0, 2000) : "",
    dialerLeadId: id(t.lead_id),
    occurredAt,
  };
}

/** Reads one webhook body. Unknown event types are ignored, not refused. */
export function parseEvent(body: unknown): ParsedEvent {
  const e = obj(body);
  if (!e) return { error: "The body is not a JSON object." };
  const eventId = id(e.id);
  if (!eventId) return { error: "The event has no id." };
  const type = str(e.type, 60);
  if (!type) return { error: "The event has no type." };
  if (!HANDLED_EVENTS.includes(type)) return { ignored: `the CRM doesn't use ${type} events` };
  const createdAt = time(e.created_at);
  if (!createdAt) return { error: "The event's created_at is not a time." };
  const data = obj(e.data);
  const base = { eventId, type, createdAt, test: e.test === true };
  if (type.startsWith("call.")) {
    const call = readCall(data?.call);
    return typeof call === "string" ? { error: call } : { ...base, kind: "call", call };
  }
  const text = readText(data?.text);
  return typeof text === "string" ? { error: text } : { ...base, kind: "text", text };
}

/** The record an event writes to. */
export function recordIdFor(event: DialerEvent): string {
  return event.kind === "call" ? `gf-call-${event.call.callId}` : `gf-text-${event.text.textId}`;
}

// ---------------------------------------------------------------------------
// A call's outcome

/** Inbound calls nobody answered: GFVMIN = a voicemail was left, GFMISS = no message. */
const MISSED_CODES = new Set(["GFMISS", "GFVMIN"]);
/** An answering machine took it. */
const MACHINE_CODES = new Set(["A", "AA", "AM", "AL", "AFAX"]);
/** Nobody came on the line: no answer, busy, disconnected, dropped. */
const NO_ANSWER_CODES = new Set(["NA", "N", "B", "AB", "DC", "ADC", "ADCT", "DROP", "PDROP", "XDROP", "NP"]);
/** The rep didn't pick an outcome (or the call is still being filed): only the length says anything. */
const UNFILED_CODES = new Set(["GFSKIP", "DISPO", "DONEM", "INCALL", "QUEUE", "NEW"]);
/** An unfiled call this long had someone on the line. */
export const UNFILED_ANSWERED_SECONDS = 30;

/** Answered / attempted / voicemail, the CRM's three call outcomes, from what the dialer says. */
export function callOutcome(call: Pick<CallFacts, "direction" | "statusCode" | "outcomeLabel" | "talkSeconds">): {
  outcome: NonNullable<Activity["outcome"]>;
  missed: boolean;
  voicemailLeft: boolean;
} {
  const code = call.statusCode ?? "";
  if (call.direction === "inbound") {
    if (MISSED_CODES.has(code)) {
      const left = code === "GFVMIN";
      return { outcome: left ? "voicemail" : "attempted", missed: true, voicemailLeft: left };
    }
    // An inbound call that reached an agent.
    return { outcome: "answered", missed: false, voicemailLeft: false };
  }
  const label = (call.outcomeLabel ?? "").toLowerCase();
  const plain = { missed: false, voicemailLeft: false };
  if (MACHINE_CODES.has(code) || /voice ?mail|answering machine/.test(label)) return { outcome: "voicemail", ...plain };
  if (NO_ANSWER_CODES.has(code) || /no answer|no pick ?up|busy|disconnected|dropped/.test(label)) {
    return { outcome: "attempted", ...plain };
  }
  if (!code || UNFILED_CODES.has(code)) {
    return { outcome: call.talkSeconds >= UNFILED_ANSWERED_SECONDS ? "answered" : "attempted", ...plain };
  }
  // The rep picked an outcome (Callback, Booked, Not interested, Sale…): someone was on the line.
  return { outcome: "answered", ...plain };
}

// ---------------------------------------------------------------------------
// Who the dialer's rep is in the CRM

export interface DialerAgent {
  id: string;
  name: string;
  email: string | null;
}

/** A CRM person and the dialer agent (email or id) they dial as (`profiles.dialer_agent`). */
export interface CrmPerson {
  displayName: string;
  dialerAgent: string | null;
}

/**
 * The CRM name of the dialer rep called `repName`: the person whose dialer
 * seat is that agent. The dialer's own name when nobody in the CRM has that
 * seat (or the name matches several agents); null when there is no rep.
 */
export function crmNameForRep(repName: string | null, agents: DialerAgent[], people: CrmPerson[]): string | null {
  if (!repName) return null;
  let matches = agents.filter((a) => a.name === repName);
  if (matches.length === 0) matches = agents.filter((a) => a.name.toLowerCase() === repName.toLowerCase());
  if (matches.length !== 1) return repName;
  const agent = matches[0]!;
  const person = people.find((p) => {
    const seat = p.dialerAgent?.trim().toLowerCase();
    return !!seat && (seat === agent.id.toLowerCase() || (!!agent.email && seat === agent.email.toLowerCase()));
  });
  return person?.displayName ?? repName;
}

// ---------------------------------------------------------------------------
// Turning an event into records

/** What the store read for one event. */
export interface EventContext {
  /** The record already saved for this call or text: by id, or (calls) a lead activity carrying its call id. */
  existing: Activity | null;
  /** Leads it may belong to: the click-to-call's CRM lead, `gf-lead-<dialer lead id>`, and the leads of contacts with this number. */
  leads: Lead[];
  /** Contacts with this number, and the contacts of those leads. */
  contacts: Contact[];
  /** Call activities of those leads (to find the setter's own click-to-call log of this call). */
  calls: Activity[];
  /** The CRM's name for the call's rep (`crmNameForRep`). */
  repName: string | null;
  /** False when the dialer's agents couldn't be read: `repName` is then the dialer's own name, a stand-in. */
  repResolved?: boolean;
}

export interface EventWrites {
  leads: Lead[];
  contacts: Contact[];
  activities: Activity[];
  /** Activities folded into another record (a setter's log that crossed the webhook), to delete. */
  deleteActivities: string[];
}

export type EventResult = ({ skipped?: undefined } & EventWrites) | { skipped: string };

/** How a setter's click-to-call log is matched to the dialer's call: logged this long before the call started… */
export const CLICK_LOG_BEFORE_MS = 2 * 60_000;
/** …up to this long after it ended (the setter marks Pickup / No Pickup after the call). */
export const CLICK_LOG_AFTER_MS = 30 * 60_000;

/** A US number the way the CRM writes it: (310) 555-0142. */
export function formatPhone(phone10: string): string {
  return `(${phone10.slice(0, 3)}) ${phone10.slice(3, 6)}-${phone10.slice(6)}`;
}

function phone10Of(phone: string | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "").slice(-10);
  return d.length === 10 ? d : null;
}

/** The lead an event belongs to: the click-to-call's lead, the synced dialer lead, then the newest lead with this number. */
function pickLead(ctx: EventContext, phone10: string | null, crmLeadId: string | null, dialerLeadId: string | null): Lead | null {
  const byId = (leadId: string) => ctx.leads.find((l) => l.id === leadId) ?? null;
  if (crmLeadId && byId(crmLeadId)) return byId(crmLeadId);
  if (dialerLeadId && byId(`gf-lead-${dialerLeadId}`)) return byId(`gf-lead-${dialerLeadId}`);
  if (!phone10) return null;
  const withPhone = new Set(ctx.contacts.filter((c) => phone10Of(c.phone) === phone10).map((c) => c.leadId));
  const matches = ctx.leads
    .filter((l) => withPhone.has(l.id))
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || a.id.localeCompare(b.id));
  return matches[0] ?? null;
}

function contactIdFor(ctx: EventContext, leadId: string, phone10: string | null): string {
  const own = ctx.contacts.filter((c) => c.leadId === leadId);
  return (own.find((c) => phone10 && phone10Of(c.phone) === phone10) ?? own[0])?.id ?? "";
}

/** A new lead for someone not in the CRM who called or texted in. */
export function inboundLead(args: {
  phone10: string;
  dialerLeadId: string | null;
  name: string | null;
  email: string | null;
  at: string;
  how: "call" | "text";
}): { lead: Lead; contact: Contact } {
  const key = args.dialerLeadId ?? `tel-${args.phone10}`;
  const name = args.name || formatPhone(args.phone10);
  const lead: Lead = {
    id: `gf-lead-${key}`,
    name,
    status: "Potential",
    owner: "",
    setter: "",
    closer: "",
    source: "organic",
    campaignName: "",
    adSetName: "",
    adName: "",
    serviceInterested: "",
    lostReason: "",
    address: "",
    url: "",
    description: "",
    createdAt: args.at,
    leadMagnet: false,
    lostFromHot: false,
    files: [],
    funnelType: "offer",
    channel: "organic",
    sourceDetail: args.how === "call" ? "Called in" : "Texted in",
  };
  const contact: Contact = {
    id: `gf-contact-${key}`,
    leadId: lead.id,
    name,
    email: args.email ?? "",
    phone: formatPhone(args.phone10),
    title: "",
  };
  return { lead, contact };
}

/** Drops undefined fields, so a record reads the same before and after a save. */
function clean<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T;
}

/** Is this event newer than the last one applied to the record? (Equal counts: a replay changes nothing.) */
function isNewer(prev: Activity | null, createdAt: string): boolean {
  const last = prev?.dialer?.eventAt;
  return !last || Date.parse(createdAt) >= Date.parse(last);
}

/** The setter's own click-to-call log of this call, not yet tied to a dialer call. */
export function findClickLog(calls: Activity[], leadId: string, call: Pick<CallFacts, "occurredAt" | "talkSeconds">): Activity | null {
  const start = Date.parse(call.occurredAt);
  const end = start + call.talkSeconds * 1000;
  const candidates = calls.filter((a) => {
    if (a.leadId !== leadId || a.kind !== "call" || a.direction !== "outbound") return false;
    if (!a.dialer?.fromCrm || a.dialer.callId) return false;
    const at = Date.parse(a.at);
    return at >= start - CLICK_LOG_BEFORE_MS && at <= end + CLICK_LOG_AFTER_MS;
  });
  candidates.sort((a, b) => Math.abs(Date.parse(a.at) - end) - Math.abs(Date.parse(b.at) - end));
  return candidates[0] ?? null;
}

/** The setter's click-to-call log put onto the dialer's record: their outcome and name win. */
export function foldClickLog(record: Activity, log: Activity): Activity {
  return clean({
    ...record,
    user: log.user,
    outcome: log.outcome,
    durationSec: record.durationSec || log.durationSec,
    mode: log.mode,
    fromMole: log.fromMole,
    voicemailDrop: log.voicemailDrop,
    dialer: clean({ ...record.dialer, fromCrm: true, requestId: log.dialer?.requestId }),
  });
}

function callMode(lead: Lead | null, occurredAt: string): CallMode {
  if (!lead) return "outbound";
  const ageHours = (Date.parse(occurredAt) - Date.parse(lead.createdAt)) / 3600_000;
  return ageHours <= 48 ? "triage" : "outbound";
}

function applyCall(event: EventBase & { call: CallFacts }, ctx: EventContext): EventResult {
  const { call } = event;
  let prev = ctx.existing;
  const writes: EventWrites = { leads: [], contacts: [], activities: [], deleteActivities: [] };

  let lead: Lead | null = prev ? ctx.leads.find((l) => l.id === prev!.leadId) ?? null : null;
  if (!prev) {
    lead = pickLead(ctx, call.phone10, call.crmLeadId, call.dialerLeadId);
    if (!lead) {
      if (call.direction === "outbound") return { skipped: "outbound call to a number the CRM doesn't have" };
      if (!call.phone10) return { skipped: "inbound call with no number to match" };
      const made = inboundLead({
        phone10: call.phone10,
        dialerLeadId: call.dialerLeadId,
        name: call.leadName,
        email: call.leadEmail,
        at: call.occurredAt,
        how: "call",
      });
      lead = made.lead;
      writes.leads.push(made.lead);
      writes.contacts.push(made.contact);
      ctx = { ...ctx, contacts: [...ctx.contacts, made.contact] };
    } else if (call.direction === "outbound") {
      prev = findClickLog(ctx.calls, lead.id, call);
    }
  } else if (!prev.dialer?.fromCrm && call.direction === "outbound") {
    // The setter's log and the dialer's record crossed (each saved before it saw the other):
    // fold the log into this record and delete it, so the call has one entry.
    const current = prev;
    const log = findClickLog(ctx.calls.filter((a) => a.id !== current.id), current.leadId, call);
    if (log) {
      prev = foldClickLog(current, log);
      writes.deleteActivities.push(log.id);
    }
  }

  const newer = isNewer(prev, event.createdAt);
  const fromCrm = !!prev?.dialer?.fromCrm;
  const { outcome, missed, voicemailLeft } = callOutcome(call);
  const before: DialerFacts = prev?.dialer ?? {};
  const latest: DialerFacts = newer
    ? {
        statusCode: call.statusCode ?? undefined,
        outcomeLabel: call.outcomeLabel ?? undefined,
        notes: call.notes ?? undefined,
        campaign: call.campaign ?? undefined,
        missed: missed || undefined,
        voicemailLeft: voicemailLeft || undefined,
        eventAt: event.createdAt,
      }
    : {};
  const review = newer && call.analysis ? call.analysis : null;
  const dialer: DialerFacts = clean({
    ...before,
    ...latest,
    callId: call.callId,
    recording: before.recording || call.recording || undefined,
    score: review?.score ?? before.score,
    grade: review?.grade ?? before.grade,
    summary: review?.summary ?? before.summary,
  });

  const leadId = prev?.leadId ?? lead!.id;
  const base: Activity = prev ?? {
    id: `gf-call-${call.callId}`,
    leadId,
    contactId: contactIdFor(ctx, leadId, call.phone10),
    kind: "call",
    at: call.occurredAt,
    user: "",
    direction: call.direction,
  };
  // The setter's own log keeps its outcome, person, length and mode; otherwise the newest event decides.
  const dialerSide: Partial<Activity> =
    fromCrm || !newer
      ? { durationSec: base.durationSec || call.talkSeconds }
      : {
          outcome,
          durationSec: call.talkSeconds,
          // A stand-in name never replaces a name already looked up.
          user: ctx.repResolved === false ? base.user || ctx.repName || "" : ctx.repName ?? base.user ?? "",
          mode: call.direction === "outbound" ? callMode(lead, call.occurredAt) : undefined,
        };
  writes.activities.push(clean({ ...base, ...dialerSide, dialer }));
  return writes;
}

function applyText(event: EventBase & { text: TextFacts }, ctx: EventContext): EventResult {
  const { text } = event;
  const prev = ctx.existing;
  const writes: EventWrites = { leads: [], contacts: [], activities: [], deleteActivities: [] };
  let lead: Lead | null = prev ? ctx.leads.find((l) => l.id === prev.leadId) ?? null : null;
  if (!prev) {
    lead = pickLead(ctx, text.phone10, null, text.dialerLeadId);
    if (!lead) {
      if (text.direction === "outbound") return { skipped: "outbound text to a number the CRM doesn't have" };
      if (!text.phone10) return { skipped: "inbound text with no number to match" };
      const made = inboundLead({
        phone10: text.phone10,
        dialerLeadId: text.dialerLeadId,
        name: null,
        email: null,
        at: text.occurredAt,
        how: "text",
      });
      lead = made.lead;
      writes.leads.push(made.lead);
      writes.contacts.push(made.contact);
      ctx = { ...ctx, contacts: [...ctx.contacts, made.contact] };
    }
  }

  const before: DialerFacts = prev?.dialer ?? {};
  const delivery =
    event.type === "text.delivered" ? "delivered" : event.type === "text.failed" ? "failed" : before.delivery;
  const consent =
    event.type === "text.opted_out" ? "opted_out" : event.type === "text.opted_in" ? "opted_in" : before.consent;
  const dialer: DialerFacts = clean({
    ...before,
    textId: text.textId,
    // A late "sent" never takes back "delivered" or "failed".
    delivery,
    consent,
    eventAt: isNewer(prev, event.createdAt) ? event.createdAt : before.eventAt,
  });

  const leadId = prev?.leadId ?? lead!.id;
  // A text the CRM already logged (the setter sent it) keeps its words, person and badges.
  const activity: Activity = prev
    ? { ...prev, dialer }
    : {
        id: `gf-text-${text.textId}`,
        leadId,
        contactId: contactIdFor(ctx, leadId, text.phone10),
        kind: "sms",
        at: text.occurredAt,
        user: text.direction === "inbound" ? lead?.name ?? "" : "",
        direction: text.direction,
        body: text.body,
        dialer,
      };
  writes.activities.push(clean(activity));
  return writes;
}

/** The records one event writes, given what the store read for it. */
export function applyDialerEvent(event: DialerEvent, ctx: EventContext): EventResult {
  return event.kind === "call" ? applyCall(event, ctx) : applyText(event, ctx);
}

// ---------------------------------------------------------------------------
// The list engine (plan §5.4, §8a.3, §5.6)

/** What the store knows about the lead's engine lists when a call is saved. */
export interface EngineCallContext {
  /** GoFunnel list ids of the engine's chain and webinar lists (crm_engine_lists.gf_list_id). */
  flowListIds: readonly string[];
  /** The lead is on a chain or webinar list right now (an active crm_engine_members row). */
  onFlowList: boolean;
  /** When the lead joined Urgent, if it is on it now. */
  urgentEnteredAt: string | null;
}

/** Calls this long before joining Urgent still count as its first call (clocks differ a little). */
const URGENT_CALL_SKEW_MS = 60_000;

/**
 * What a saved call does to the list engine:
 * - every call marks the lead dirty (the engine looks again on its next tick);
 * - an answered call made from one of the engine's chain or webinar lists (`call.list.id`), or answered while the
 *   lead is on one (click-to-call included), is a connection: `connected_at`, which takes the lead off every chain and
 *   webinar list, every Urgent copy included (§8a.3). 7FRT and post-booking lists don't care (§5.4);
 * - the first outbound call while the lead is on Urgent is its `first_call_at` (Urgent speed, §5.6).
 */
export function engineCallEffect(
  activity: Pick<Activity, "kind" | "outcome" | "at" | "direction">,
  call: Pick<CallFacts, "listId">,
  ctx: EngineCallContext,
): { dirty: true; connectedAt: string | null; firstCallAt: string | null } {
  const fromFlowList = !!call.listId && ctx.flowListIds.includes(call.listId);
  const connectedAt = activity.kind === "call" && activity.outcome === "answered" && (fromFlowList || ctx.onFlowList) ? activity.at : null;
  const firstCallAt =
    activity.kind === "call" && activity.direction === "outbound" && ctx.urgentEnteredAt &&
    Date.parse(activity.at) >= Date.parse(ctx.urgentEnteredAt) - URGENT_CALL_SKEW_MS
      ? activity.at
      : null;
  return { dirty: true, connectedAt, firstCallAt };
}

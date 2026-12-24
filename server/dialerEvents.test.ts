/**
 * Run: node --import tsx --test server/dialerEvents.test.ts
 *
 * The dialer's webhooks: the signature check, reading an event, and the CRM
 * records each event writes. No database and no network: the webhook function
 * is only driven down the paths that answer before saving anything.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

delete process.env.CRM_DATABASE_URL;
process.env.GOFUNNEL_API_KEY = "test-gofunnel";
process.env.GOFUNNEL_BASE_URL = "https://gofunnel.test";
globalThis.fetch = (async (input: string | URL | Request) => {
  throw new Error(`unexpected fetch ${String(input)}`);
}) as typeof fetch;

const {
  verifySignature,
  parseEvent,
  callOutcome,
  crmNameForRep,
  applyDialerEvent,
  findClickLog,
  formatPhone,
  HANDLED_EVENTS,
  engineCallEffect,
} = await import("./dialerEvents.js");
type DialerEvent = import("./dialerEvents.js").DialerEvent;
type EventContext = import("./dialerEvents.js").EventContext;
type Activity = import("../src/types.js").Activity;
type Lead = import("../src/types.js").Lead;
type Contact = import("../src/types.js").Contact;

const SECRET = "whsec_test_secret_for_unit_tests";
const NOW = Date.parse("2026-12-22T15:00:00Z");

function sign(body: string, at = NOW, secret = SECRET): string {
  const t = Math.floor(at / 1000);
  return `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
}

// ---------------------------------------------------------------------------
// Signature

test("a correct signature is accepted", () => {
  const body = '{"id":"evt_1"}';
  assert.equal(verifySignature(SECRET, body, sign(body), NOW), true);
  assert.equal(verifySignature(SECRET, body, sign(body).replace(",", " , "), NOW), true, "spaces around parts");
});

test("a wrong, missing, malformed or stale signature is refused", () => {
  const body = '{"id":"evt_1"}';
  assert.equal(verifySignature(SECRET, body, null, NOW), false, "no header");
  assert.equal(verifySignature(SECRET, body, "", NOW), false, "empty header");
  assert.equal(verifySignature("", body, sign(body), NOW), false, "no secret");
  assert.equal(verifySignature(SECRET, body, sign(body, NOW, "whsec_other"), NOW), false, "other secret");
  assert.equal(verifySignature(SECRET, '{"id":"evt_2"}', sign(body), NOW), false, "body changed");
  assert.equal(verifySignature(SECRET, body, sign(body, NOW - 301_000), NOW), false, "older than five minutes");
  assert.equal(verifySignature(SECRET, body, sign(body, NOW + 301_000), NOW), false, "more than five minutes ahead");
  assert.equal(verifySignature(SECRET, body, sign(body, NOW - 299_000), NOW), true, "just inside five minutes");
  const t = Math.floor(NOW / 1000);
  assert.equal(verifySignature(SECRET, body, `t=${t}`, NOW), false, "no v1");
  assert.equal(verifySignature(SECRET, body, `t=${t},v1=abc`, NOW), false, "short v1");
  assert.equal(verifySignature(SECRET, body, `t=${t},v1=${"z".repeat(64)}`, NOW), false, "not hex");
  assert.equal(verifySignature(SECRET, body, `t=${t},v1=${"é".repeat(64)}`, NOW), false, "non-ascii, no throw");
  assert.equal(verifySignature(SECRET, body, `t=abc,v1=${"0".repeat(64)}`, NOW), false, "t not a number");
  const good = sign(body).split(",")[1];
  assert.equal(verifySignature(SECRET, body, `v1=${"0".repeat(64)},${good},t=${t}`, NOW), false, "first v1 is the one checked");
});

// ---------------------------------------------------------------------------
// Fixtures: Dana Ortiz of Ortiz Roofing, (310) 555-0142

const LEAD: Lead = {
  id: "lead-dana",
  name: "Dana Ortiz",
  status: "Potential",
  owner: "",
  setter: "Raff Talbot",
  closer: "",
  source: "facebook",
  campaignName: "",
  adSetName: "",
  adName: "",
  serviceInterested: "",
  lostReason: "",
  address: "",
  url: "",
  description: "Ortiz Roofing",
  createdAt: "2026-12-22T10:00:00.000Z",
  leadMagnet: false,
  lostFromHot: false,
  files: [],
  funnelType: "offer",
  channel: "paid",
};
const CONTACT: Contact = { id: "contact-dana", leadId: LEAD.id, name: "Dana Ortiz", email: "dana@ortizroofing.example", phone: "(310) 555-0142", title: "Owner" };

function ctx(over: Partial<EventContext> = {}): EventContext {
  return { existing: null, leads: [LEAD], contacts: [CONTACT], calls: [], repName: "Raff Talbot", ...over };
}

function callEnvelope(type: string, call: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) {
  return {
    id: `evt_${type.replace(/\W/g, "")}_1`,
    type,
    created_at: "2026-12-22T14:05:00.000Z",
    client_id: "client-1",
    ...extra,
    data: {
      call: {
        id: "call-1",
        gofunnel_call_id: "gf-1",
        direction: "outbound",
        phone_number: "+13105550142",
        occurred_at: "2026-12-22T14:00:00.000Z",
        talk_seconds: 95,
        status_code: "GFCBK",
        disposition: { label: "Callback", is_sale: false, is_dnc: false, schedules_callback: true },
        notes: "Call back after 5",
        campaign: { id: "camp-1", name: "Click-to-call (manual)" },
        list: { id: "list-1", name: "Manual dials" },
        rep: { name: "eyad shawky", seller_id: null },
        lead: { id: "dl-1", first_name: "Dana", last_name: "Ortiz", email: null, phone: "+13105550142", custom_fields: {} },
        recording: null,
        analysis: null,
        ...call,
      },
    },
  };
}

function textEnvelope(type: string, text: Record<string, unknown> = {}, created = "2026-12-22T14:05:00.000Z") {
  const inbound = !["text.sent", "text.delivered", "text.failed"].includes(type);
  return {
    id: `evt_${type.replace(/\W/g, "")}_${created.slice(14, 16)}`,
    type,
    created_at: created,
    client_id: "client-1",
    data: {
      text: {
        id: "text-1",
        direction: inbound ? "inbound" : "outbound",
        body: inbound ? "Yes, call me after 5" : "Hey Dana, Raff here",
        from: inbound ? "+13105550142" : "+13105550100",
        to: inbound ? "+13105550100" : "+13105550142",
        lead_id: "dl-1",
        occurred_at: "2026-12-22T14:00:00.000Z",
        ...text,
      },
    },
  };
}

function parsed(body: unknown): DialerEvent {
  const e = parseEvent(body);
  assert.ok(!("error" in e) && !("ignored" in e), `parse failed: ${JSON.stringify(e)}`);
  return e as DialerEvent;
}

function written(event: DialerEvent, context: EventContext) {
  const r = applyDialerEvent(event, context);
  assert.equal(r.skipped, undefined, `skipped: ${r.skipped}`);
  return r as import("../server/dialerEvents.js").EventWrites;
}

// ---------------------------------------------------------------------------
// Reading an event

test("a call event is read the way the dialer sends it", () => {
  const e = parsed(callEnvelope("call.dispositioned", { lead: { id: "dl-1", first_name: "Dana", last_name: "Ortiz", custom_fields: { "CRM lead id": "lead-dana" } } }));
  assert.equal(e.kind, "call");
  if (e.kind !== "call") return;
  assert.deepEqual(
    { id: e.eventId, phone: e.call.phone10, code: e.call.statusCode, rep: e.call.repName, crm: e.call.crmLeadId, name: e.call.leadName, test: e.test },
    { id: "evt_calldispositioned_1", phone: "3105550142", code: "GFCBK", rep: "eyad shawky", crm: "lead-dana", name: "Dana Ortiz", test: false },
  );
});

test("events the CRM doesn't use are ignored; broken ones are refused", () => {
  assert.ok("ignored" in parseEvent({ id: "evt_1", type: "call.inbound_ringing", created_at: "2026-12-22T14:00:00Z", data: {} }));
  assert.ok("error" in parseEvent(null));
  assert.ok("error" in parseEvent([]));
  assert.ok("error" in parseEvent({ type: "call.ended" }), "no id");
  assert.ok("error" in parseEvent({ id: "evt 1; drop", type: "call.ended", created_at: "2026-12-22T14:00:00Z" }), "unsafe id");
  assert.ok("error" in parseEvent({ ...callEnvelope("call.ended"), created_at: "yesterday" }));
  assert.ok("error" in parseEvent(callEnvelope("call.ended", { direction: "sideways" })));
  assert.ok("error" in parseEvent(callEnvelope("call.ended", { id: "" })));
  assert.ok("error" in parseEvent(callEnvelope("call.ended", { occurred_at: null })));
  assert.ok("error" in parseEvent({ ...textEnvelope("text.received"), data: {} }));
  assert.equal(parsed(callEnvelope("call.ended", {}, { test: true })).test, true);
  assert.ok(HANDLED_EVENTS.includes("text.opted_out") && !HANDLED_EVENTS.includes("call.inbound_ringing"));
});

// ---------------------------------------------------------------------------
// Outcomes (codes and labels seen in the dialer's own events)

test("each dialer result becomes the CRM's answered / attempted / voicemail", () => {
  const out = (direction: "inbound" | "outbound", statusCode: string | null, outcomeLabel: string | null, talkSeconds = 20) =>
    callOutcome({ direction, statusCode, outcomeLabel, talkSeconds });
  assert.equal(out("outbound", "A", "Voicemail").outcome, "voicemail");
  assert.equal(out("outbound", "AA", null).outcome, "voicemail");
  assert.equal(out("outbound", "LVM", "Left voicemail").outcome, "voicemail");
  assert.equal(out("outbound", "NA", "No answer", 17).outcome, "attempted");
  assert.equal(out("outbound", "B", null).outcome, "attempted");
  assert.equal(out("outbound", "DROP", null).outcome, "attempted");
  assert.equal(out("outbound", "GFCBK", "Callback", 35).outcome, "answered");
  assert.equal(out("outbound", "NI", "Not interested").outcome, "answered");
  assert.equal(out("outbound", "GFBOOK", "Booked").outcome, "answered");
  assert.equal(out("outbound", "GFSKIP", "Missing disposition", 178).outcome, "answered");
  assert.equal(out("outbound", "GFSKIP", "Missing disposition", 2).outcome, "attempted");
  assert.equal(out("outbound", null, null, 0).outcome, "attempted");
  assert.deepEqual(out("inbound", "GFMISS", "Missed callback, no message", 0), { outcome: "attempted", missed: true, voicemailLeft: false });
  assert.deepEqual(out("inbound", "GFVMIN", "Missed callback, left a voicemail", 9), { outcome: "voicemail", missed: true, voicemailLeft: true });
  assert.deepEqual(out("inbound", "GFBOOK", "Booked", 65), { outcome: "answered", missed: false, voicemailLeft: false });
});

test("the dialer's rep is shown under their CRM name", () => {
  const agents = [
    { id: "a-1", name: "eyad shawky", email: "es+agent@gofunnel.ai" },
    { id: "a-2", name: "Eyad Shawky", email: "es@gofunnel.ai" },
    { id: "a-3", name: "Marcus Bell", email: null },
  ];
  const people = [
    { displayName: "Raff Talbot", dialerAgent: "ES+Agent@gofunnel.ai" },
    { displayName: "Marcus Bell (CRM)", dialerAgent: "a-3" },
  ];
  assert.equal(crmNameForRep("eyad shawky", agents, people), "Raff Talbot", "by the seat's email, any case");
  assert.equal(crmNameForRep("Eyad Shawky", agents, people), "Eyad Shawky", "another agent with no CRM person keeps the dialer's name");
  assert.equal(crmNameForRep("MARCUS BELL", agents, people), "Marcus Bell (CRM)", "by the seat's id, name in any case");
  assert.equal(crmNameForRep("Nobody Known", agents, people), "Nobody Known");
  assert.equal(crmNameForRep("EYAD SHAWKY", agents, people), "EYAD SHAWKY", "two agents match: not guessed");
  assert.equal(crmNameForRep(null, agents, people), null);
});

// ---------------------------------------------------------------------------
// Calls

test("an outbound call lands on the lead with that number, by its rep", () => {
  const { activities, leads, contacts } = written(parsed(callEnvelope("call.ended")), ctx());
  assert.equal(leads.length + contacts.length, 0);
  assert.deepEqual(activities, [
    {
      id: "gf-call-call-1",
      leadId: "lead-dana",
      contactId: "contact-dana",
      kind: "call",
      at: "2026-12-22T14:00:00.000Z",
      user: "Raff Talbot",
      direction: "outbound",
      outcome: "answered",
      durationSec: 95,
      mode: "triage",
      dialer: {
        callId: "call-1",
        statusCode: "GFCBK",
        outcomeLabel: "Callback",
        notes: "Call back after 5",
        campaign: "Click-to-call (manual)",
        eventAt: "2026-12-22T14:05:00.000Z",
      },
    },
  ]);
});

test("later events update the same record; an older one arriving late undoes nothing", () => {
  const first = written(parsed(callEnvelope("call.ended", { status_code: "GFSKIP", disposition: null, talk_seconds: 4 })), ctx()).activities[0]!;
  assert.equal(first.outcome, "attempted");

  const later = parsed({
    ...callEnvelope("call.recording_ready", { recording: { url: "https://rec.example/1", expires_at: "2026-12-22T15:10:00Z" }, analysis: { score: 82, grade: "B", summary: "Wants a quote", has_transcript: true } }),
    created_at: "2026-12-22T14:10:00.000Z",
  });
  const second = written(later, ctx({ existing: first })).activities[0]!;
  assert.equal(second.id, first.id);
  assert.equal(second.outcome, "answered");
  assert.equal(second.dialer?.statusCode, "GFCBK");
  assert.deepEqual([second.dialer?.recording, second.dialer?.score, second.dialer?.grade], [true, 82, "B"]);

  // call.ended from 14:05 delivered again after a retry: the 14:10 facts stay.
  const late = written(parsed(callEnvelope("call.ended", { status_code: "GFSKIP", disposition: null, talk_seconds: 4 })), ctx({ existing: second })).activities[0]!;
  assert.deepEqual(late, second);
});

test("when the dialer's agents can't be read, the dialer's name stands in but never replaces a CRM name", () => {
  const stand = ctx({ repName: "eyad shawky", repResolved: false });
  const first = written(parsed(callEnvelope("call.ended")), stand).activities[0]!;
  assert.equal(first.user, "eyad shawky", "a new record gets the dialer's name");
  const resolved = written(parsed({ ...callEnvelope("call.dispositioned"), created_at: "2026-12-22T14:06:00.000Z" }), ctx({ existing: first })).activities[0]!;
  assert.equal(resolved.user, "Raff Talbot", "the next event with the lookup working fixes it");
  const later = written(parsed({ ...callEnvelope("call.recording_ready"), created_at: "2026-12-22T14:07:00.000Z" }), ctx({ existing: resolved, repName: "eyad shawky", repResolved: false })).activities[0]!;
  assert.equal(later.user, "Raff Talbot");
});

test("the click-to-call's CRM lead wins over another lead with the same number", () => {
  const other: Lead = { ...LEAD, id: "lead-dana-old", createdAt: "2026-12-23T00:00:00.000Z" };
  const otherContact: Contact = { ...CONTACT, id: "contact-old", leadId: other.id };
  const leads = [LEAD, other];
  const contacts = [CONTACT, otherContact];
  const plain = written(parsed(callEnvelope("call.ended")), ctx({ leads, contacts })).activities[0]!;
  assert.equal(plain.leadId, "lead-dana-old", "no hint: the newest lead with the number");
  const hinted = parsed(callEnvelope("call.ended", { lead: { id: "dl-1", custom_fields: { "CRM lead id": "lead-dana" } } }));
  assert.equal(written(hinted, ctx({ leads, contacts })).activities[0]!.leadId, "lead-dana");
});

test("an outbound call to a number the CRM doesn't have is not saved", () => {
  const r = applyDialerEvent(parsed(callEnvelope("call.ended", { phone_number: "+13105550199", lead: null })), ctx());
  assert.match(r.skipped ?? "", /outbound call/);
});

test("a missed call from someone new makes a lead the Inbox shows", () => {
  const e = parsed(
    callEnvelope("call.inbound_missed", {
      direction: "inbound",
      phone_number: "+13105550177",
      status_code: "GFVMIN",
      disposition: { label: "Missed callback, left a voicemail" },
      talk_seconds: 9,
      rep: null,
      lead: { id: "dl-77", first_name: null, last_name: null, phone: "+13105550177", custom_fields: {} },
      recording: { url: "https://rec.example/vm", expires_at: "2026-12-22T15:10:00Z" },
    }),
  );
  const { leads, contacts, activities } = written(e, ctx({ leads: [], contacts: [], repName: null }));
  assert.deepEqual(
    leads.map((l) => [l.id, l.name, l.status, l.sourceDetail, l.createdAt]),
    [["gf-lead-dl-77", "(310) 555-0177", "Potential", "Called in", "2026-12-22T14:00:00.000Z"]],
  );
  assert.deepEqual(contacts.map((c) => [c.id, c.leadId, c.phone]), [["gf-contact-dl-77", "gf-lead-dl-77", "(310) 555-0177"]]);
  const a = activities[0]!;
  assert.deepEqual(
    [a.id, a.leadId, a.contactId, a.direction, a.outcome, a.user, a.dialer?.missed, a.dialer?.voicemailLeft, a.dialer?.recording, a.mode],
    ["gf-call-call-1", "gf-lead-dl-77", "gf-contact-dl-77", "inbound", "voicemail", "", true, true, true, undefined],
  );
});

test("a new caller the dialer knows by name gets that name; a withheld number is not saved", () => {
  const named = parsed(callEnvelope("call.inbound_missed", { direction: "inbound", phone_number: "+13105550178", status_code: "GFMISS", lead: { id: null, first_name: "Marcus", last_name: "Bell", phone: "+13105550178" } }));
  const { leads } = written(named, ctx({ leads: [], contacts: [] }));
  assert.deepEqual(leads.map((l) => [l.id, l.name]), [["gf-lead-tel-3105550178", "Marcus Bell"]]);

  const withheld = parsed(callEnvelope("call.inbound_missed", { direction: "inbound", phone_number: null, status_code: "GFMISS", lead: null }));
  assert.match(applyDialerEvent(withheld, ctx()).skipped ?? "", /no number/);
});

test("the setter's click-to-call log gets the dialer's facts, keeping their outcome and name", () => {
  const log: Activity = {
    id: "act-browser-1",
    leadId: "lead-dana",
    contactId: "contact-dana",
    kind: "call",
    at: "2026-12-22T14:02:10.000Z",
    user: "Dana Setter",
    direction: "outbound",
    outcome: "attempted",
    durationSec: 0,
    mode: "triage",
    voicemailDrop: true,
    dialer: { fromCrm: true, requestId: "req-1" },
  };
  const merged = written(parsed(callEnvelope("call.ended")), ctx({ calls: [log] })).activities[0]!;
  assert.equal(merged.id, "act-browser-1", "no second timeline entry");
  assert.deepEqual(
    [merged.user, merged.outcome, merged.voicemailDrop, merged.durationSec, merged.at, merged.dialer?.callId, merged.dialer?.requestId, merged.dialer?.statusCode],
    ["Dana Setter", "attempted", true, 95, "2026-12-22T14:02:10.000Z", "call-1", "req-1", "GFCBK"],
  );

  // The next event finds it by call id (the store passes it as existing): still the setter's.
  const again = written(parsed({ ...callEnvelope("call.analyzed", { analysis: { score: 70, grade: "C", summary: "ok" } }), created_at: "2026-12-22T14:20:00.000Z" }), ctx({ existing: merged })).activities[0]!;
  assert.deepEqual([again.id, again.user, again.outcome, again.dialer?.score], ["act-browser-1", "Dana Setter", "attempted", 70]);

  // A log from long before this call is another call: not merged.
  const old = { ...log, at: "2026-12-22T12:00:00.000Z" };
  assert.equal(findClickLog([old], "lead-dana", { occurredAt: "2026-12-22T14:00:00.000Z", talkSeconds: 95 }), null);
  // Already tied to another dialer call: not merged.
  const taken = { ...log, dialer: { ...log.dialer, callId: "call-0" } };
  assert.equal(written(parsed(callEnvelope("call.ended")), ctx({ calls: [taken] })).activities[0]!.id, "gf-call-call-1");
});

test("a setter's log that crossed the dialer's record is folded into it, and deleted", () => {
  // Both were saved before either saw the other: the dialer's record and the setter's log.
  const record = written(parsed(callEnvelope("call.ended")), ctx()).activities[0]!;
  const log: Activity = {
    id: "act-browser-2",
    leadId: "lead-dana",
    contactId: "contact-dana",
    kind: "call",
    at: "2026-12-22T14:03:30.000Z",
    user: "Dana Setter",
    direction: "outbound",
    outcome: "attempted",
    durationSec: 0,
    mode: "triage",
    fromMole: false,
    dialer: { fromCrm: true, requestId: "req-2" },
  };
  const next = parsed({ ...callEnvelope("call.recording_ready", { recording: { url: "https://rec.example/2" } }), created_at: "2026-12-22T14:09:00.000Z" });
  const r = written(next, ctx({ existing: record, calls: [record, log] }));
  assert.deepEqual(r.deleteActivities, ["act-browser-2"]);
  const a = r.activities[0]!;
  assert.deepEqual(
    [a.id, a.user, a.outcome, a.durationSec, a.dialer?.fromCrm, a.dialer?.requestId, a.dialer?.recording],
    ["gf-call-call-1", "Dana Setter", "attempted", 95, true, "req-2", true],
  );
  // Nothing to fold: nothing deleted.
  assert.deepEqual(written(next, ctx({ existing: record, calls: [record] })).deleteActivities, []);
});

// ---------------------------------------------------------------------------
// Texts

test("a text from a lead lands on their SMS tab", () => {
  const a = written(parsed(textEnvelope("text.received")), ctx()).activities[0]!;
  assert.deepEqual(a, {
    id: "gf-text-text-1",
    leadId: "lead-dana",
    contactId: "contact-dana",
    kind: "sms",
    at: "2026-12-22T14:00:00.000Z",
    user: "Dana Ortiz",
    direction: "inbound",
    body: "Yes, call me after 5",
    dialer: { textId: "text-1", eventAt: "2026-12-22T14:05:00.000Z" },
  });
});

test("a text the CRM sent keeps its sender; delivery is added, and a late 'sent' doesn't undo it", () => {
  const sentByCrm: Activity = {
    id: "gf-text-text-1",
    leadId: "lead-dana",
    contactId: "contact-dana",
    kind: "sms",
    at: "2026-12-22T14:00:01.000Z",
    user: "Raff Talbot",
    direction: "outbound",
    body: "Hey Dana, Raff here",
    auto: true,
  };
  const delivered = written(parsed(textEnvelope("text.delivered", {}, "2026-12-22T14:07:00.000Z")), ctx({ existing: sentByCrm })).activities[0]!;
  assert.deepEqual(delivered, { ...sentByCrm, dialer: { textId: "text-1", delivery: "delivered", eventAt: "2026-12-22T14:07:00.000Z" } });
  const lateSent = written(parsed(textEnvelope("text.sent", {}, "2026-12-22T14:05:00.000Z")), ctx({ existing: delivered })).activities[0]!;
  assert.deepEqual(lateSent, delivered);
  const failed = written(parsed(textEnvelope("text.failed", {}, "2026-12-22T14:08:00.000Z")), ctx({ existing: delivered })).activities[0]!;
  assert.equal(failed.dialer?.delivery, "failed");
});

test("a text from someone new makes a lead; a text out to an unknown number is not saved", () => {
  const e = parsed(textEnvelope("text.received", { from: "+13105550188", lead_id: "dl-88" }));
  const { leads, contacts, activities } = written(e, ctx({ leads: [], contacts: [] }));
  assert.deepEqual(leads.map((l) => [l.id, l.name, l.sourceDetail]), [["gf-lead-dl-88", "(310) 555-0188", "Texted in"]]);
  assert.equal(contacts[0]!.phone, "(310) 555-0188");
  assert.deepEqual([activities[0]!.leadId, activities[0]!.user], ["gf-lead-dl-88", "(310) 555-0188"]);

  const out = parsed(textEnvelope("text.sent", { to: "+13105550199", lead_id: null }));
  assert.match(applyDialerEvent(out, ctx({ leads: [], contacts: [] })).skipped ?? "", /outbound text/);
});

test("STOP and START mark the lead's text", () => {
  const stop = written(parsed(textEnvelope("text.opted_out", { body: "STOP" })), ctx()).activities[0]!;
  assert.deepEqual([stop.body, stop.dialer?.consent], ["STOP", "opted_out"]);
});

test("phone numbers are written the CRM's way", () => {
  assert.equal(formatPhone("3105550142"), "(310) 555-0142");
});

// ---------------------------------------------------------------------------
// The webhook function, down every path that answers before saving

process.env.GOFUNNEL_WEBHOOK_SECRET = SECRET;
const { POST } = await import("../api/webhooks/gofunnel.js");

function post(body: string, signature?: string | null): Promise<Response> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signature) headers["x-gofunnel-signature"] = signature;
  return POST(new Request("https://crm.test/api/webhooks/gofunnel", { method: "POST", headers, body }));
}

test("the webhook refuses unsigned and badly signed requests with 401", async () => {
  const body = JSON.stringify(callEnvelope("call.ended"));
  assert.equal((await post(body)).status, 401);
  assert.equal((await post(body, sign(body, Date.now(), "whsec_wrong"))).status, 401);
  assert.equal((await post(body, sign(body, Date.now() - 10 * 60_000))).status, 401);
  const res = await post(body.replace("GFCBK", "SALE"), sign(body, Date.now()));
  assert.equal(res.status, 401, "body changed after signing");
  assert.equal(((await res.json()) as { error: { code: string } }).error.code, "bad_signature");
});

test("the webhook answers test, unused and unreadable events without saving", async () => {
  const testBody = JSON.stringify(callEnvelope("call.ended", {}, { test: true }));
  const t = await post(testBody, sign(testBody, Date.now()));
  assert.deepEqual([t.status, await t.json()], [200, { ok: true, test: true, saved: [] }]);

  const ringing = JSON.stringify({ id: "evt_r", type: "call.inbound_ringing", created_at: new Date().toISOString(), data: {} });
  const r = await post(ringing, sign(ringing, Date.now()));
  assert.equal(r.status, 200);
  assert.match(((await r.json()) as { ignored: string }).ignored, /call.inbound_ringing/);

  const junk = "not json";
  assert.equal((await post(junk, sign(junk, Date.now()))).status, 422);
  const broken = JSON.stringify({ ...callEnvelope("call.ended"), data: {} });
  assert.equal((await post(broken, sign(broken, Date.now()))).status, 422);
});

test("the webhook says it isn't set up when the secret is missing", async () => {
  delete process.env.GOFUNNEL_WEBHOOK_SECRET;
  const body = JSON.stringify(callEnvelope("call.ended"));
  assert.equal((await post(body, sign(body, Date.now()))).status, 503);
  process.env.GOFUNNEL_WEBHOOK_SECRET = SECRET;
});

// ---------------------------------------------------------------------------
// The list engine (plan §5.4, §8a.3, §5.6)

test("a call carries the dialer's campaign and list ids (call.campaign.id, call.list.id)", () => {
  const e = parsed(callEnvelope("call.ended", { campaign: { id: "camp-stl", name: "Speed To Lead" }, list: { id: "gf-urgent", name: "Urgent Dials 3m" } }));
  assert.ok(e.kind === "call");
  if (e.kind !== "call") return;
  assert.deepEqual([e.call.campaignId, e.call.listId], ["camp-stl", "gf-urgent"]);
  const none = parsed(callEnvelope("call.ended", { campaign: null, list: null }));
  assert.ok(none.kind === "call" && none.call.listId === null && none.call.campaignId === null);
});

test("engine: an answered call on a chain list connects the lead; a miss only marks it dirty", () => {
  const flow = { flowListIds: ["gf-urgent", "gf-stl", "gf-organic7", "gf-web_optin"], onFlowList: false, urgentEnteredAt: null };
  const answered = { kind: "call" as const, outcome: "answered" as const, at: "2026-12-22T14:00:00.000Z", direction: "outbound" as const };
  assert.deepEqual(engineCallEffect(answered, { listId: "gf-organic7" }, flow), { dirty: true, connectedAt: "2026-12-22T14:00:00.000Z", firstCallAt: null });
  // Not answered: no connection, still dirty.
  assert.deepEqual(engineCallEffect({ ...answered, outcome: "attempted" }, { listId: "gf-organic7" }, flow), { dirty: true, connectedAt: null, firstCallAt: null });
  // Answered from 7FRT / a post-booking list, while not on any chain or webinar list: those lists keep the lead.
  assert.equal(engineCallEffect(answered, { listId: "gf-frt7" }, flow).connectedAt, null);
  // Click-to-call (no list) answered while the lead is on a chain or webinar list: connected.
  assert.equal(engineCallEffect(answered, { listId: null }, { ...flow, onFlowList: true }).connectedAt, "2026-12-22T14:00:00.000Z");
});

test("engine: the first outbound call while the lead is on Urgent is its first_call_at", () => {
  const ctx = { flowListIds: ["gf-urgent"], onFlowList: true, urgentEnteredAt: "2026-12-22T13:59:30.000Z" };
  const call = { kind: "call" as const, outcome: "attempted" as const, at: "2026-12-22T14:00:00.000Z", direction: "outbound" as const };
  assert.equal(engineCallEffect(call, { listId: "gf-urgent" }, ctx).firstCallAt, "2026-12-22T14:00:00.000Z");
  assert.equal(engineCallEffect(call, { listId: "gf-urgent" }, { ...ctx, urgentEnteredAt: null }).firstCallAt, null, "not on Urgent");
  assert.equal(engineCallEffect({ ...call, direction: "inbound" }, { listId: null }, ctx).firstCallAt, null, "they called us");
  assert.equal(engineCallEffect({ ...call, at: "2026-12-22T13:50:00.000Z" }, { listId: null }, ctx).firstCallAt, null, "before joining Urgent");
});

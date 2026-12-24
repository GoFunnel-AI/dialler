/** Run: npx tsx --test server/closeWebhook.test.ts — Close's webhook: signature, dedupe, merges, instant Urgent, returns. */
import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { Lead } from "../src/types.js";
import { evaluate } from "../src/lib/engine/evaluate.js";
import type { ListId } from "../src/lib/engine/lists.js";
import { newLead, snapshotOf, type CloseLead } from "./closePlan.js";
import { fetchCloseLead, takeRefresh } from "./closeSync.js";
import {
  actionFor,
  CLOSE_SIGNATURE_WINDOW_SEC,
  parseCloseEvent,
  planLinkChange,
  receiveCloseWebhook,
  verifyCloseSignature,
  type CloseEvent,
  type ReceiveDeps,
} from "./closeWebhook.js";
import { handleInstant, type InstantIo } from "./closeWebhookStore.js";
import { buildFacts, datedReturns, type CachedLead } from "./engineFacts.js";
import { decideLead, type Loaded } from "./engineRun.js";
import { planLeadWrites, type EngineList } from "./engineRunPlan.js";

// A made-up key (64 hex characters, like Close's signature_key).
const KEY = "4f1c2a9b8d7e6f50112233445566778899aabbccddeeff001122334455667788";
const NOW = Date.UTC(2026, 11, 24, 15, 0, 0);
const NOW_SEC = Math.floor(NOW / 1000);
const MIN = 60_000;
const HOUR = 60 * MIN;

const sign = (raw: string, ts = String(NOW_SEC), key = KEY) => createHmac("sha256", Buffer.from(key, "hex")).update(ts + raw).digest("hex");
const headers = (raw: string, ts = String(NOW_SEC), key = KEY) => new Headers({ "close-sig-hash": sign(raw, ts, key), "close-sig-timestamp": ts });

const eventBody = (over: Record<string, unknown> = {}) => ({
  subscription_id: "whsub_1",
  event: {
    id: "ev_1",
    object_type: "lead",
    action: "created",
    object_id: "lead_dana2",
    lead_id: "lead_dana2",
    date_created: "2026-12-24T14:59:58.000000",
    date_updated: "2026-12-24T14:59:58.000000",
    data: { id: "lead_dana2", date_created: "2026-12-24T14:59:57.000000+00:00" },
    meta: {},
    ...over,
  },
});

function fakeDeps(over: Partial<ReceiveDeps> = {}) {
  const claimed = new Set<string>();
  const calls = { claim: 0, refresh: [] as string[], work: [] as string[] };
  const deps: ReceiveDeps = {
    secret: KEY,
    now: NOW,
    enabled: true,
    async claim(e) {
      calls.claim++;
      const k = `${e.eventId}|${e.version}`;
      if (claimed.has(k)) return false;
      claimed.add(k);
      return true;
    },
    async markRefresh(e) {
      calls.refresh.push(e.closeLeadId!);
    },
    async work(e, action) {
      calls.work.push(`${e.type}:${action}`);
    },
    ...over,
  };
  return { deps, calls };
}

// --- Signature ---------------------------------------------------------------------------------------------------

test("signature: Close's HMAC of timestamp + body with the hex key passes; anything else fails", () => {
  const raw = JSON.stringify(eventBody());
  const ts = String(NOW_SEC);
  assert.equal(verifyCloseSignature(KEY, raw, sign(raw), ts, NOW), true);
  assert.equal(verifyCloseSignature(KEY, raw + " ", sign(raw), ts, NOW), false, "body changed");
  assert.equal(verifyCloseSignature(KEY, raw, sign(raw, ts, "00".repeat(32)), ts, NOW), false, "other key");
  assert.equal(verifyCloseSignature(KEY, raw, sign(raw), String(NOW_SEC + 1), NOW), false, "timestamp is signed");
  assert.equal(verifyCloseSignature(KEY, raw, null, ts, NOW), false);
  assert.equal(verifyCloseSignature(KEY, raw, "zz", ts, NOW), false);
  assert.equal(verifyCloseSignature(KEY, raw, sign(raw), null, NOW), false);
  assert.equal(verifyCloseSignature("not-hex", raw, sign(raw), ts, NOW), false);
});

test("signature window: 73 hours back (Close retries for 72), not further, and not from the future", () => {
  const raw = "{}";
  const at = (ageSec: number) => String(NOW_SEC - ageSec);
  assert.equal(CLOSE_SIGNATURE_WINDOW_SEC, 73 * 3600);
  assert.equal(verifyCloseSignature(KEY, raw, sign(raw, at(72 * 3600)), at(72 * 3600), NOW), true);
  assert.equal(verifyCloseSignature(KEY, raw, sign(raw, at(73 * 3600)), at(73 * 3600), NOW), true);
  assert.equal(verifyCloseSignature(KEY, raw, sign(raw, at(73 * 3600 + 1)), at(73 * 3600 + 1), NOW), false);
  assert.equal(verifyCloseSignature(KEY, raw, sign(raw, at(-3600)), at(-3600), NOW), false);
});

// --- The request -------------------------------------------------------------------------------------------------

test("a bad signature → 401, and nothing is claimed or done", async () => {
  const raw = JSON.stringify(eventBody());
  const { deps, calls } = fakeDeps();
  const bad = new Headers({ "close-sig-hash": "0".repeat(64), "close-sig-timestamp": String(NOW_SEC) });
  const r = await receiveCloseWebhook(raw, bad, deps);
  assert.equal(r.status, 401);
  assert.equal(r.background, null);
  assert.deepEqual([calls.claim, calls.work.length, calls.refresh.length], [0, 0, 0]);
  const unsigned = await receiveCloseWebhook(raw, new Headers(), deps);
  assert.equal(unsigned.status, 401);
});

test("no CLOSE_WEBHOOK_SECRET → 503; CLOSE_SYNC off → 200 and nothing saved", async () => {
  const raw = JSON.stringify(eventBody());
  assert.equal((await receiveCloseWebhook(raw, headers(raw), fakeDeps({ secret: undefined }).deps)).status, 503);
  const { deps, calls } = fakeDeps({ enabled: false });
  const r = await receiveCloseWebhook(raw, headers(raw), deps);
  assert.deepEqual([r.status, r.body.off], [200, true]);
  assert.deepEqual([calls.claim, calls.work.length], [0, 0]);
});

test("a repeated event → 200 and a no-op; a later version of it is new", async () => {
  const raw = JSON.stringify(eventBody());
  const { deps, calls } = fakeDeps();
  const first = await receiveCloseWebhook(raw, headers(raw), deps);
  await first.background;
  assert.deepEqual([first.status, calls.work], [200, ["lead.created:instant"]]);
  const again = await receiveCloseWebhook(raw, headers(raw), deps);
  assert.deepEqual([again.status, again.body.duplicate, again.background], [200, true, null]);
  assert.deepEqual(calls.work, ["lead.created:instant"], "nothing done the second time");
  const later = JSON.stringify(eventBody({ date_updated: "2026-12-24T15:00:30.000000" }));
  await (await receiveCloseWebhook(later, headers(later), deps)).background;
  assert.equal(calls.work.length, 2);
});

test("other lead events are marked for the minute sync; events not about a lead are ignored", async () => {
  const { deps, calls } = fakeDeps();
  const updated = JSON.stringify(eventBody({ id: "ev_2", object_type: "contact", action: "updated", object_id: "cont_1", data: { id: "cont_1", lead_id: "lead_dana2" } }));
  const r = await receiveCloseWebhook(updated, headers(updated), deps);
  assert.deepEqual([r.status, r.background, calls.refresh, calls.work], [200, null, ["lead_dana2"], []]);
  const orphan = JSON.stringify(eventBody({ id: "ev_3", object_type: "user", action: "updated", lead_id: null, object_id: "user_1", data: {} }));
  const o = await receiveCloseWebhook(orphan, headers(orphan), deps);
  assert.deepEqual([o.status, o.body.ignored], [200, "user.updated"]);
});

test("a background failure is logged, never thrown into the answer", async () => {
  const raw = JSON.stringify(eventBody());
  const { deps } = fakeDeps({ work: async () => { throw new Error("Close answered 502."); } });
  const r = await receiveCloseWebhook(raw, headers(raw), deps);
  assert.equal(r.status, 200);
  await r.background; // resolves
});

test("which events are instant, merge, delete or refresh", () => {
  const kind = (object_type: string, action: string, extra: Record<string, unknown> = {}) => {
    const e = parseCloseEvent(eventBody({ object_type, action, ...extra }));
    assert.ok(!("error" in e));
    return actionFor(e as CloseEvent);
  };
  assert.equal(kind("lead", "created"), "instant");
  assert.equal(kind("contact", "created", { data: { id: "cont_1", lead_id: "lead_dana2" } }), "instant");
  for (const a of ["created", "updated", "scheduled", "canceled", "deleted", "completed"]) assert.equal(kind("activity.meeting", a), "instant");
  assert.equal(kind("lead", "updated"), "refresh");
  assert.equal(kind("opportunity", "updated"), "refresh");
  assert.equal(kind("lead", "deleted", { data: null }), "delete");
  assert.equal(kind("lead", "merged", { meta: { merge_source_lead_id: "lead_old", merge_destination_lead_id: "lead_dana2" } }), "merge");
  assert.deepEqual(parseCloseEvent(eventBody({ action: "merged", meta: {} , lead_id: null, object_id: null, data: null })), { error: "The merge event doesn't name both leads." });
});

// --- Merges and deletes ------------------------------------------------------------------------------------------

test("a merged-away lead: its Close row moves to the destination's CRM lead, and the CRM lead left with none is gone", () => {
  const e = parseCloseEvent(eventBody({ action: "merged", meta: { merge_source_lead_id: "lead_old", merge_destination_lead_id: "lead_keep" } })) as CloseEvent;
  const links = [
    { close_id: "lead_old", lead_id: "close-lead_old", deleted: false },
    { close_id: "lead_keep", lead_id: "close-lead_keep", deleted: false },
  ];
  assert.deepEqual(planLinkChange(e, links), { closeId: "lead_old", repointTo: "close-lead_keep", touched: ["close-lead_old", "close-lead_keep"], gone: ["close-lead_old"] });
  // Both Close leads were already one CRM lead: nothing moves and it isn't gone.
  const same = links.map((l) => ({ ...l, lead_id: "close-lead_keep" }));
  assert.deepEqual(planLinkChange(e, same), { closeId: "lead_old", repointTo: null, touched: ["close-lead_keep"], gone: [] });
});

test("a deleted Close lead: gone only when its CRM lead has no other Close lead left", () => {
  const e = parseCloseEvent(eventBody({ action: "deleted", data: null })) as CloseEvent;
  const alone = [{ close_id: "lead_dana2", lead_id: "close-lead_dana", deleted: false }];
  assert.deepEqual(planLinkChange(e, alone)?.gone, ["close-lead_dana"]);
  const twin = [...alone, { close_id: "lead_dana", lead_id: "close-lead_dana", deleted: false }];
  assert.deepEqual(planLinkChange(e, twin)?.gone, []);
  assert.deepEqual(planLinkChange(e, [])?.touched, [], "a Close lead the CRM never had changes nothing");
});

test("a gone lead (no Close lead left) leaves every list it was on", () => {
  const rows = (links: { total: number; live: number }) => ({
    leadId: "close-lead_old",
    lead: { createdAt: new Date(NOW - MIN).toISOString(), status: "Potential" as Lead["status"] },
    contacts: [{ id: "c1", phone: "(212) 555-0142" }],
    sets: [],
    answeredCalls: [],
    closeLinks: links,
  });
  const live = buildFacts(rows({ total: 1, live: 1 }), null, NOW).facts;
  assert.equal(live.gone, false);
  assert.ok(evaluate(live, [], NOW).enter.some((x) => x.listId === "urgent"));
  const gone = buildFacts(rows({ total: 1, live: 0 }), null, NOW).facts;
  assert.equal(gone.gone, true);
  const out = evaluate(gone, [{ listId: "urgent" }, { listId: "frt7" }], NOW);
  assert.deepEqual(out.exit.map((x) => [x.listId, x.reason]), [["urgent", "gone"], ["frt7", "gone"]]);
  assert.deepEqual(out.enter, []);
  // A lead that never came from Close (no rows) isn't gone.
  assert.equal(buildFacts(rows({ total: 0, live: 0 }), null, NOW).facts.gone, false);
});

// --- Instant: a new lead on Urgent within seconds (shadow), with Close's answer mocked -----------------------------

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const closeLead = (over: Partial<CloseLead> = {}): CloseLead => ({
  id: "lead_dana2",
  name: "Dana Ortiz",
  display_name: "Dana Ortiz",
  description: "",
  status_label: "Potential",
  date_created: "2026-12-24T14:59:57.000000+00:00",
  date_updated: "2026-12-24T14:59:58.000000+00:00",
  contacts: [{ id: "cont_1", name: "Dana Ortiz", title: null, emails: [{ email: "dana@ortizroofing.com" }], phones: [{ phone: "+12125550142" }] }],
  opportunities: [],
  custom: { Source: "Organic" },
  ...over,
});

const LISTS = new Map<ListId, EngineList>(
  (["urgent", "stl", "frt7"] as ListId[]).map((id, i) => [id, { list_id: id, gf_campaign_id: "camp-stl", gf_list_id: `gf-${id}`, dialed: true, sync_enabled: true, sort: i }]),
);

/** An in-memory stand-in for the database: the mirror's new lead, and the engine's evaluation in shadow mode. */
function memoryIo(existing?: { leadId: string; createdAt: number; connectedAt?: number }) {
  const leads = new Map<string, Loaded>();
  const engine = new Map<string, CachedLead>();
  const members: { leadId: string; listId: ListId; dialerStatus: string | null; arrivalEventAt?: string }[] = [];
  const outboxAdds: string[] = [];
  const returns: [string, string][] = [];
  const loaded = (leadId: string, createdAt: number, phone: string): Loaded => ({
    lead: { createdAt: new Date(createdAt).toISOString(), status: "Potential" },
    contacts: [{ id: `${leadId}-c`, phone }],
    sets: [],
    calls: [],
    cached: null,
    close_links: { total: 1, live: 1 },
    members: [],
    open_outbox: [],
  });
  if (existing) {
    leads.set(existing.leadId, loaded(existing.leadId, existing.createdAt, "(212) 555-0142"));
    engine.set(existing.leadId, { evaluated_at: new Date(existing.createdAt).toISOString(), webinar_joined_at: null, connected_at: existing.connectedAt ? new Date(existing.connectedAt).toISOString() : null, claimed_by: null });
  }
  const io: InstantIo = {
    fetchLead: fetchCloseLead,
    async save(close) {
      if (existing) return { leadId: existing.leadId }; // sameLead matched the CRM lead the person already is
      const { lead, contacts } = newLead(close, snapshotOf(close, new Map()));
      leads.set(lead.id, loaded(lead.id, Date.parse(lead.createdAt), contacts[0]!.phone));
      return { leadId: lead.id };
    },
    async recordReturn(leadId, at) {
      returns.push([leadId, at]);
      engine.set(leadId, { ...engine.get(leadId)!, returned_at: at });
    },
    async evaluate(leadId) {
      const data = { ...leads.get(leadId)!, cached: engine.get(leadId) ?? null };
      const { built, evaluation } = decideLead(leadId, data, NOW);
      const plan = planLeadWrites({
        evaluation, members: [], openOutbox: [], lists: LISTS, mode: "shadow", sendsOn: true,
        phone10: built.facts.phone10, phoneState: built.phoneState, phoneReason: built.phoneReason, othersInDialer: new Set(),
      });
      for (const e of plan.enters) {
        members.push({ leadId, listId: e.listId, dialerStatus: e.dialerStatus });
        if (e.add) outboxAdds.push(e.listId);
      }
    },
    async stampArrival(leadId, at) {
      for (const m of members) if (m.leadId === leadId && m.listId === "urgent") m.arrivalEventAt ??= at;
    },
    async sendNow() {},
  };
  return { io, members, outboxAdds, returns };
}

test("lead.created for a new lead → read from Close (mocked), saved, and on Urgent straight away (shadow: nothing sent)", async () => {
  process.env.CLOSE_API_KEY = "test-key-not-real";
  const asked: string[] = [];
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    asked.push(`${init?.method ?? "GET"} ${String(url).split("?")[0]}`);
    return new Response(JSON.stringify(closeLead()), { status: 200, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  const event = parseCloseEvent(eventBody()) as CloseEvent;
  const { io, members, outboxAdds, returns } = memoryIo();
  const result = await handleInstant(event, io);
  assert.deepEqual(asked, ["GET https://api.close.com/api/v1/lead/lead_dana2/"], "one GET to Close, nothing else");
  assert.deepEqual(result, { leadId: "close-lead_dana2", returned: false });
  assert.deepEqual(returns, [], "a brand-new person is a first arrival, not a return");
  const urgent = members.find((m) => m.listId === "urgent");
  assert.ok(urgent, "Urgent membership written");
  assert.equal(urgent.dialerStatus, null, "shadow: nothing goes to the dialer");
  assert.equal(urgent.arrivalEventAt, event.at, "the Close event's time is kept for Urgent speed");
  assert.deepEqual(outboxAdds, []);
});

test("Close no longer has the lead (404): nothing is saved", async () => {
  process.env.CLOSE_API_KEY = "test-key-not-real";
  globalThis.fetch = (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch;
  const { io, members } = memoryIo();
  const result = await handleInstant(parseCloseEvent(eventBody()) as CloseEvent, io);
  assert.equal(result.leadId, null);
  assert.deepEqual(members, []);
});

// --- Dated returns (§4.4) ----------------------------------------------------------------------------------------

test("lead.created matching an existing CRM lead → a dated return, and the lead is back on Urgent though it connected before", async () => {
  process.env.CLOSE_API_KEY = "test-key-not-real";
  globalThis.fetch = (async () => new Response(JSON.stringify(closeLead()), { status: 200 })) as unknown as typeof fetch;
  const event = parseCloseEvent(eventBody()) as CloseEvent;
  const tenDaysAgo = NOW - 10 * 24 * HOUR;
  const { io, members, returns } = memoryIo({ leadId: "close-lead_dana", createdAt: tenDaysAgo, connectedAt: tenDaysAgo + HOUR });
  const result = await handleInstant(event, io);
  assert.deepEqual(result, { leadId: "close-lead_dana", returned: true });
  assert.deepEqual(returns, [["close-lead_dana", event.leadCreatedAt]]);
  assert.ok(members.some((m) => m.listId === "urgent"), "back on Urgent: the connection was before the return");
});

test("datedReturns: the saved return is an arrival, unless it is within 30 minutes of the first arrival or a booking", () => {
  const cached = (at: number): CachedLead => ({ evaluated_at: null, webinar_joined_at: null, connected_at: null, claimed_by: null, returned_at: new Date(at).toISOString() });
  const created = NOW - 5 * 24 * HOUR;
  assert.deepEqual(datedReturns(cached(NOW), created, []), [NOW]);
  assert.deepEqual(datedReturns(null, created, []), []);
  assert.deepEqual(datedReturns(cached(created + 10 * MIN), created, []), [], "the same arrival (Close made its own lead a moment later)");
  const selfBooking = { id: "s1", status: "Demo Booked" as const, bookedVia: "calendly", setAt: NOW - 5 * MIN, demoAt: NOW + 24 * HOUR };
  assert.deepEqual(datedReturns(cached(NOW), created, [selfBooking]), [], "a Calendly booking that made the lead stays a self-booking");
  assert.deepEqual(datedReturns(cached(NOW), created, [{ ...selfBooking, setAt: NOW - 2 * HOUR }]), [NOW]);
});

// --- The minute sync's refresh marks ------------------------------------------------------------------------------

test("refresh marks: the oldest first, at most 50 a run", () => {
  const marks = Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`lead_${i}`, `2026-12-24T14:${String(i).padStart(2, "0")}:00`]));
  const taken = takeRefresh(marks);
  assert.equal(taken.length, 50);
  assert.equal(taken[0]![0], "lead_0");
  assert.equal(taken[49]![0], "lead_49");
  assert.deepEqual(takeRefresh(undefined), []);
});

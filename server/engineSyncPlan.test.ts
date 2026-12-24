/** Run: npx tsx --test server/engineSyncPlan.test.ts — the sender's batches, order, keys, write counter and answers. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { ListId } from "../src/lib/engine/lists.js";
import { phoneKey } from "./engineRunPlan.js";
import {
  alreadyOnListToRedo,
  contactFor,
  decide,
  FAILED_RETRY_MS,
  idempotencyKey,
  IN_FLIGHT_RETRY_MS,
  MAX_ATTEMPTS,
  planSends,
  RATE_LIMIT_WAIT_MS,
  readAddAnswer,
  takeSlot,
  type OutboxRow,
  type SendContext,
} from "./engineSyncPlan.js";

const NOW = Date.UTC(2026, 11, 24, 15, 0, 0);
let seq = 0;
const row = (over: Partial<OutboxRow> = {}): OutboxRow => {
  seq += 1;
  return { id: seq, member_id: 100 + seq, op: "add", phone10: `212555${String(seq % 10000).padStart(4, "0")}`, after_outbox_id: null, batch_key: null, state: "pending", attempts: 0, list_id: "organic7", member_exited: false, ...over };
};
const ALL: ListId[] = ["urgent", "stl", "direct", "optin", "organic7", "paid7", "web_direct", "web_optin", "frt7"];
const ctx = (over: Partial<SendContext> = {}): SendContext => ({
  afterStates: new Map(),
  sendableLists: new Set(ALL),
  sortOf: new Map(ALL.map((l, i) => [l, i + 1])),
  activeInDialer: new Map(),
  ...over,
});

test("removes before adds; then Urgent first, then Webinar Direct, then list order", () => {
  const rows = [row({ list_id: "organic7" }), row({ list_id: "web_direct" }), row({ op: "remove", list_id: "stl" }), row({ list_id: "urgent" }), row({ list_id: "stl" })];
  const plan = planSends(rows, ctx());
  assert.deepEqual(plan.batches.map((b) => `${b.op}:${b.listId}`), ["remove:stl", "add:urgent", "add:web_direct", "add:stl", "add:organic7"]);
});

test("one batch per list and op, at most 500 people each, oldest rows first", () => {
  const rows = Array.from({ length: 501 }, () => row({ list_id: "organic7" })).reverse();
  const plan = planSends(rows, ctx());
  assert.deepEqual(plan.batches.map((b) => b.rows.length), [500, 1]);
  assert.ok(plan.batches[0]!.rows[0]!.id < plan.batches[0]!.rows[1]!.id);
});

test("an add waits for the remove in after_outbox_id until it is done (or cancelled)", () => {
  const remove = row({ op: "remove", list_id: "urgent" });
  const add = row({ list_id: "stl", after_outbox_id: remove.id });
  const first = planSends([remove, add], ctx({ afterStates: new Map([[remove.id, "pending"]]) }));
  assert.deepEqual(first.batches.map((b) => `${b.op}:${b.listId}`), ["remove:urgent"]);
  const after = planSends([add], ctx({ afterStates: new Map([[remove.id, "done"]]) }));
  assert.deepEqual(after.batches.map((b) => `${b.op}:${b.listId}`), ["add:stl"]);
  const cancelled = planSends([add], ctx({ afterStates: new Map([[remove.id, "cancelled"]]) }));
  assert.equal(cancelled.batches.length, 1);
});

test("stale adds are cancelled: the member left before its add went", () => {
  const stale = row({ member_exited: true });
  const plan = planSends([stale, row()], ctx());
  assert.deepEqual(plan.cancel.map((c) => c.id), [stale.id]);
  assert.equal(plan.batches[0]!.rows.length, 1);
});

test("a remove of a phone another active member on that list still has is cancelled", () => {
  const remove = row({ op: "remove", phone10: "2125550123", list_id: "organic7" });
  const plan = planSends([remove], ctx({ activeInDialer: new Map([[phoneKey("organic7", "2125550123"), [999]]]) }));
  assert.deepEqual(plan.cancel.map((c) => c.id), [remove.id]);
  assert.equal(plan.batches.length, 0);
  // Same phone on ANOTHER list doesn't count.
  assert.equal(planSends([remove], ctx({ activeInDialer: new Map([[phoneKey("stl", "2125550123"), [999]]]) })).batches.length, 1);
  // Its own member (re-added after an old copy was on the list) doesn't count either.
  assert.equal(planSends([remove], ctx({ activeInDialer: new Map([[phoneKey("organic7", "2125550123"), [remove.member_id]]]) })).batches.length, 1);
});

test("two adds of one phone to one list: one send, the other is a shared phone", () => {
  const a = row({ phone10: "2125550123" });
  const b = row({ phone10: "2125550123" });
  const plan = planSends([a, b], ctx());
  assert.deepEqual(plan.shared, [b.id]);
  assert.deepEqual(plan.batches[0]!.rows.map((r) => r.id), [a.id]);
});

test("lists not sending are skipped, not cancelled", () => {
  const plan = planSends([row({ list_id: "rga" })], ctx());
  assert.deepEqual(plan, { cancel: [], shared: [], batches: [] });
});

test("Idempotency-Key lsengine-<op>-<first id>-<count>; a re-formed batch gets a new one", () => {
  assert.equal(idempotencyKey("add", 41, 3, 0), "lsengine-add-41-3");
  assert.equal(idempotencyKey("remove", 41, 3, 2), "lsengine-remove-41-3-r2");
  const plan = planSends([row({ id: 900, attempts: 0 }), row({ id: 901, attempts: 0 })], ctx());
  assert.equal(plan.batches[0]!.key, "lsengine-add-900-2");
});

test("a batch sent with no answer is sent again with the SAME key and rows, before anything new", () => {
  const a = row({ state: "sending", batch_key: "lsengine-add-7-2", attempts: 1 });
  const b = row({ state: "sending", batch_key: "lsengine-add-7-2", attempts: 1 });
  const plan = planSends([row({ list_id: "urgent" }), a, b], ctx());
  assert.equal(plan.batches[0]!.key, "lsengine-add-7-2");
  assert.equal(plan.batches[0]!.resend, true);
  assert.deepEqual(plan.batches[0]!.rows.map((r) => r.id), [a.id, b.id]);
});

test("write counter: 8 a minute, a new minute starts again at 1", () => {
  let c = takeSlot(null, "2026-12-24T15:00:00Z");
  assert.deepEqual(c, { minute: "2026-12-24T15:00:00Z", used: 1 });
  for (let i = 2; i <= 8; i++) {
    c = takeSlot(c, "2026-12-24T15:00:00Z");
    assert.equal(c?.used, i);
  }
  assert.equal(takeSlot(c, "2026-12-24T15:00:00Z"), null);
  assert.deepEqual(takeSlot({ minute: "2026-12-24T15:00:00Z", used: 8 }, "2026-12-24T15:01:00Z"), { minute: "2026-12-24T15:01:00Z", used: 1 });
});

test("answers: 2xx done; 409 with Retry-After waits (same key); 409 without fails", () => {
  assert.deepEqual(decide(202, null, 1, NOW), { kind: "done" });
  assert.deepEqual(decide(409, 30, 1, NOW), { kind: "wait", nextAttemptAt: NOW + 30_000 });
  assert.deepEqual(decide(409, null, 1, NOW), { kind: "failed", nextAttemptAt: NOW + FAILED_RETRY_MS });
});

test("answers: 422 → new key now; 429 backs off (Retry-After, else a minute)", () => {
  assert.deepEqual(decide(422, null, 1, NOW), { kind: "retry", nextAttemptAt: NOW });
  assert.deepEqual(decide(429, 20, 1, NOW), { kind: "retry", nextAttemptAt: NOW + 20_000 });
  assert.deepEqual(decide(429, null, 1, NOW), { kind: "retry", nextAttemptAt: NOW + RATE_LIMIT_WAIT_MS });
});

test("answers: no answer (timeout, network, 5xx) counts as still running: same key, a minute later", () => {
  assert.deepEqual(decide(null, null, 1, NOW), { kind: "in_flight", nextAttemptAt: NOW + IN_FLIGHT_RETRY_MS });
  assert.deepEqual(decide(503, null, 1, NOW), { kind: "in_flight", nextAttemptAt: NOW + IN_FLIGHT_RETRY_MS });
});

test("answers: other refusals fail; after 10 tries anything but success is failed, retried hourly", () => {
  assert.equal(decide(400, null, 1, NOW).kind, "failed");
  assert.equal(decide(404, null, 1, NOW).kind, "failed");
  for (const status of [null, 503, 422, 429]) assert.deepEqual(decide(status, 5, MAX_ATTEMPTS, NOW), { kind: "failed", nextAttemptAt: NOW + FAILED_RETRY_MS }, String(status));
  assert.equal(decide(200, null, MAX_ATTEMPTS, NOW).kind, "done");
});

test("add answer: suppressed and rejected people are not_in_dialer with their reason; the rest in_dialer", () => {
  const { outcomes, alreadyOnList } = readAddAnswer(
    { added: 1, already_on_list: 0, suppressed_contacts: [{ index: 0, phone: "x", reason: "do_not_call", message: "On DNC" }], rejected: [{ index: 2, reason: "invalid phone" }, { index: 9, reason: "out of range" }] },
    3,
  );
  assert.deepEqual(outcomes, [
    { index: 0, status: "not_in_dialer", reason: "do_not_call" },
    { index: 1, status: "in_dialer", reason: null },
    { index: 2, status: "not_in_dialer", reason: "invalid phone" },
  ]);
  assert.equal(alreadyOnList, 0);
  assert.equal(readAddAnswer({ already_on_list: 2 }, 2).alreadyOnList, 2);
  assert.equal(readAddAnswer(null, 1).outcomes[0]!.status, "in_dialer");
});

test("already_on_list on a new membership → remove then add: whom, given only a count", () => {
  const p = (index: number, over: Partial<{ inDialer: boolean; stale: boolean; readded: boolean }> = {}) => ({ index, inDialer: true, stale: false, readded: false, ...over });
  assert.deepEqual(alreadyOnListToRedo([p(0)], 1), [0], "a batch of one");
  assert.deepEqual(alreadyOnListToRedo([p(0), p(1, { inDialer: false })], 1), [0], "everyone who went in");
  assert.deepEqual(alreadyOnListToRedo([p(0), p(1, { stale: true }), p(2)], 1), [1], "the one an earlier membership left in the dialer");
  assert.deepEqual(alreadyOnListToRedo([p(0), p(1), p(2)], 1), [], "can't tell: left as they are");
  assert.deepEqual(alreadyOnListToRedo([p(0, { readded: true })], 1), [], "never re-added twice");
  assert.deepEqual(alreadyOnListToRedo([p(0)], 0), []);
});

test("every add carries CRM lead id, Source, Opted into and Path", () => {
  assert.deepEqual(
    contactFor({ leadId: "close-lead_1", phone10: "2125550123", leadName: "Dana Ortiz", contactName: "", email: "dana@ortizroofing.example", source: "Organic", optedInto: "offer-playbook", path: "optin" }),
    {
      phone: "+12125550123",
      first_name: "Dana",
      last_name: "Ortiz",
      email: "dana@ortizroofing.example",
      fields: { "CRM lead id": "close-lead_1", Source: "Organic", "Opted into": "offer-playbook", Path: "optin" },
    },
  );
  assert.deepEqual(contactFor({ leadId: "l2", phone10: "2125550124", leadName: "", contactName: "Sam", email: "nope", source: null, optedInto: "", path: null }), {
    phone: "+12125550124",
    first_name: "Sam",
    fields: { "CRM lead id": "l2" },
  });
});

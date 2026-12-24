/** Run: npx tsx --test server/engineRunPlan.test.ts — what one evaluation writes: memberships and outbox rows. */
import { test } from "node:test";
import assert from "node:assert/strict";
import type { Evaluation } from "../src/lib/engine/evaluate.js";
import type { ListId } from "../src/lib/engine/lists.js";
import { engineMode, membersForEvaluate, phoneKey, planLeadWrites, sendable, type EngineList, type PlanInput } from "./engineRunPlan.js";

const list = (list_id: ListId, over: Partial<EngineList> = {}): EngineList => ({
  list_id,
  gf_campaign_id: `camp-${list_id}`,
  gf_list_id: `gf-${list_id}`,
  dialed: list_id !== "nurture",
  sync_enabled: true,
  sort: 1,
  ...over,
});
// Urgent and Speed To Lead share one campaign (§8a.21).
const LISTS = new Map<ListId, EngineList>([
  ["urgent", list("urgent", { gf_campaign_id: "camp-stl" })],
  ["stl", list("stl", { gf_campaign_id: "camp-stl" })],
  ["organic7", list("organic7")],
  ["web_optin", list("web_optin")],
  ["frt7", list("frt7", { sync_enabled: false })],
  ["nurture", list("nurture", { gf_campaign_id: null, gf_list_id: null, sync_enabled: false })],
]);

const evaluation = (enter: ListId[], exit: ListId[] = []): Pick<Evaluation, "enter" | "exit"> => ({
  enter: enter.map((listId) => ({ listId, group: null, dueExitAt: 1000 })),
  exit: exit.map((listId) => ({ listId, reason: "rules" as const })),
});
const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  evaluation: evaluation([]),
  members: [],
  openOutbox: [],
  lists: LISTS,
  mode: "live",
  sendsOn: true,
  phone10: "2125550123",
  phoneState: "ok",
  phoneReason: null,
  othersInDialer: new Set(),
  ...over,
});

test("CRM_ENGINE: off unless exactly shadow or live", () => {
  assert.equal(engineMode(undefined), "off");
  assert.equal(engineMode(""), "off");
  assert.equal(engineMode("on"), "off");
  assert.equal(engineMode(" Shadow "), "shadow");
  assert.equal(engineMode("live"), "live");
});

test("a list sends only in live mode, with CRM_DIALER_SENDS, sync_enabled, a GoFunnel list id, and dialed", () => {
  const l = list("organic7");
  assert.equal(sendable(l, "live", true), true);
  assert.equal(sendable(l, "shadow", true), false);
  assert.equal(sendable(l, "live", false), false);
  assert.equal(sendable({ ...l, sync_enabled: false }, "live", true), false);
  assert.equal(sendable({ ...l, gf_list_id: null }, "live", true), false);
  assert.equal(sendable(LISTS.get("nurture"), "live", true), false);
  assert.equal(sendable(undefined, "live", true), false);
});

test("shadow: memberships only, never an outbox row", () => {
  const plan = planLeadWrites(input({ mode: "shadow", evaluation: evaluation(["stl"], ["urgent"]), members: [{ id: 1, list_id: "urgent", phone10: "2125550123", dialer_status: null }] }));
  assert.deepEqual(plan.exits, [{ memberId: 1, reason: "rules" }]);
  assert.deepEqual(plan.removes, []);
  assert.equal(plan.enters.length, 1);
  assert.equal(plan.enters[0]!.add, false);
  assert.equal(plan.enters[0]!.dialerStatus, null);
});

test("live hand-off on one campaign: Urgent → Speed To Lead removes first, and the add waits for that remove", () => {
  const plan = planLeadWrites(input({ evaluation: evaluation(["stl"], ["urgent"]), members: [{ id: 7, list_id: "urgent", phone10: "2125550123", dialer_status: "in_dialer" }] }));
  assert.deepEqual(plan.removes, [{ memberId: 7, phone10: "2125550123", afterOutboxId: null }]);
  assert.equal(plan.enters[0]!.add, true);
  assert.equal(plan.enters[0]!.dialerStatus, "pending");
  assert.equal(plan.enters[0]!.afterRemoveOfMember, 7);
});

test("an add on another campaign doesn't wait (the sender still sends removes first)", () => {
  const plan = planLeadWrites(input({ evaluation: evaluation(["organic7"], ["stl"]), members: [{ id: 7, list_id: "stl", phone10: "2125550123", dialer_status: "in_dialer" }] }));
  assert.equal(plan.enters[0]!.afterRemoveOfMember, null);
  assert.equal(plan.enters[0]!.afterOutboxId, null);
});

test("an add waits for an open remove from an earlier tick on the same campaign", () => {
  const plan = planLeadWrites(input({ evaluation: evaluation(["stl"]), openOutbox: [{ id: 55, member_id: 3, op: "remove", state: "pending", list_id: "urgent" }] }));
  assert.equal(plan.enters[0]!.afterOutboxId, 55);
});

test("no US/Canada phone: not_in_dialer with the reason, nothing sent (shadow too)", () => {
  for (const mode of ["live", "shadow"] as const) {
    const plan = planLeadWrites(input({ mode, phone10: null, phoneState: "outside_region", phoneReason: "This number is outside the US and Canada.", evaluation: evaluation(["urgent"]) }));
    assert.deepEqual(plan.enters.map((e) => [e.dialerStatus, e.dialerReason, e.add]), [["not_in_dialer", "This number is outside the US and Canada.", false]], mode);
  }
});

test("a list not switched on yet (sync_enabled off): membership only, status left for the cutover", () => {
  const plan = planLeadWrites(input({ evaluation: evaluation(["frt7"]) }));
  assert.deepEqual(plan.enters.map((e) => [e.dialerStatus, e.add]), [[null, false]]);
});

test("Nurture is never sent", () => {
  const plan = planLeadWrites(input({ evaluation: evaluation(["nurture"]) }));
  assert.deepEqual(plan.enters.map((e) => [e.dialerStatus, e.add]), [[null, false]]);
});

test("shared phone on enter: another lead already has it in the dialer on that list → in_dialer, no add", () => {
  const plan = planLeadWrites(input({ evaluation: evaluation(["organic7"]), othersInDialer: new Set([phoneKey("organic7", "2125550123")]) }));
  assert.deepEqual(plan.enters.map((e) => [e.dialerStatus, e.add]), [["in_dialer", false]]);
});

test("shared phone on exit: removed only when no other active member on that list still uses it", () => {
  const members = [{ id: 9, list_id: "organic7" as const, phone10: "2125550123", dialer_status: "in_dialer" }];
  const kept = planLeadWrites(input({ evaluation: evaluation([], ["organic7"]), members, othersInDialer: new Set([phoneKey("organic7", "2125550123")]) }));
  assert.deepEqual(kept.removes, []);
  assert.deepEqual(kept.exits, [{ memberId: 9, reason: "rules" }]);
  const removed = planLeadWrites(input({ evaluation: evaluation([], ["organic7"]), members }));
  assert.equal(removed.removes.length, 1);
});

test("stale add: leaving before the add went cancels it, and nothing is removed", () => {
  const plan = planLeadWrites(input({
    evaluation: evaluation([], ["urgent"]),
    members: [{ id: 4, list_id: "urgent", phone10: "2125550123", dialer_status: "pending" }],
    openOutbox: [{ id: 40, member_id: 4, op: "add", state: "pending", list_id: "urgent" }],
  }));
  assert.deepEqual(plan.cancelOutbox, [40]);
  assert.deepEqual(plan.removes, []);
});

test("leaving while the add is in flight: the remove waits for that add", () => {
  const plan = planLeadWrites(input({
    evaluation: evaluation([], ["urgent"]),
    members: [{ id: 4, list_id: "urgent", phone10: "2125550123", dialer_status: "pending" }],
    openOutbox: [{ id: 40, member_id: 4, op: "add", state: "sending", list_id: "urgent" }],
  }));
  assert.deepEqual(plan.cancelOutbox, []);
  assert.deepEqual(plan.removes, [{ memberId: 4, phone10: "2125550123", afterOutboxId: 40 }]);
});

test("leaving after a failed add: the add is cancelled and a remove goes anyway (it may have landed)", () => {
  const plan = planLeadWrites(input({
    evaluation: evaluation([], ["urgent"]),
    members: [{ id: 4, list_id: "urgent", phone10: "2125550123", dialer_status: "failed" }],
    openOutbox: [{ id: 40, member_id: 4, op: "add", state: "failed", list_id: "urgent" }],
  }));
  assert.deepEqual(plan.cancelOutbox, [40]);
  assert.equal(plan.removes.length, 1);
});

test("leaving a list it was never sent to (shadow era, or held back): no remove", () => {
  for (const dialer_status of [null, "not_in_dialer"]) {
    const plan = planLeadWrites(input({ evaluation: evaluation([], ["organic7"]), members: [{ id: 2, list_id: "organic7", phone10: "2125550123", dialer_status }] }));
    assert.deepEqual(plan.removes, [], String(dialer_status));
  }
});

test("Nurture's owner is the claimant saved last time", () => {
  assert.deepEqual(
    membersForEvaluate([{ id: 1, list_id: "nurture", phone10: null, dialer_status: null }, { id: 2, list_id: "frt7", phone10: null, dialer_status: null }], "Harry Mundi"),
    [{ listId: "nurture", owner: "Harry Mundi" }, { listId: "frt7" }],
  );
});

test("M2: a member the dialer has gets its remove queued in shadow mode too (rollback from live)", () => {
  const plan = planLeadWrites(input({ mode: "shadow", evaluation: evaluation([], ["organic7"]), members: [{ id: 9, list_id: "organic7", phone10: "2125550123", dialer_status: "in_dialer" }] }));
  assert.deepEqual(plan.removes, [{ memberId: 9, phone10: "2125550123", afterOutboxId: null }]);
});

test("M2: a list whose sync is off still gets the remove of a member the dialer has", () => {
  const lists = new Map(LISTS);
  lists.set("organic7", list("organic7", { sync_enabled: false }));
  const plan = planLeadWrites(input({ lists, evaluation: evaluation([], ["organic7"]), members: [{ id: 9, list_id: "organic7", phone10: "2125550123", dialer_status: "in_dialer" }] }));
  assert.equal(plan.removes.length, 1);
});

test("M6: a staying member whose phone changed: old number removed, new number added after it", () => {
  const plan = planLeadWrites(input({ phone10: "2125550199", members: [{ id: 5, list_id: "organic7", phone10: "2125550123", dialer_status: "in_dialer" }] }));
  assert.deepEqual(plan.removes, [{ memberId: 5, phone10: "2125550123", afterOutboxId: null }]);
  assert.deepEqual(plan.rephones, [{ memberId: 5, listId: "organic7", phone10: "2125550199", dialerStatus: "pending", dialerReason: null, add: true, afterOutboxId: null, afterRemoveOfMember: 5 }]);
});

test("M6: no phone at entry, then a phone: the member goes in", () => {
  const plan = planLeadWrites(input({ phone10: "2125550199", members: [{ id: 5, list_id: "organic7", phone10: null, dialer_status: "not_in_dialer" }] }));
  assert.deepEqual(plan.removes, []);
  assert.deepEqual(plan.rephones.map((r) => [r.phone10, r.dialerStatus, r.add]), [["2125550199", "pending", true]]);
});

test("M6: the phone goes away: old number removed, member not_in_dialer with the reason", () => {
  const plan = planLeadWrites(input({ phone10: null, phoneReason: "There's no phone number on file.", members: [{ id: 5, list_id: "organic7", phone10: "2125550123", dialer_status: "in_dialer" }] }));
  assert.equal(plan.removes.length, 1);
  assert.deepEqual(plan.rephones.map((r) => [r.phone10, r.dialerStatus, r.dialerReason, r.add]), [[null, "not_in_dialer", "There's no phone number on file.", false]]);
});

test("M6: same phone, or Nurture: nothing changes", () => {
  assert.deepEqual(planLeadWrites(input({ members: [{ id: 5, list_id: "organic7", phone10: "2125550123", dialer_status: "in_dialer" }] })).rephones, []);
  assert.deepEqual(planLeadWrites(input({ phone10: "2125550199", members: [{ id: 6, list_id: "nurture", phone10: "2125550123", dialer_status: null }] })).rephones, []);
});

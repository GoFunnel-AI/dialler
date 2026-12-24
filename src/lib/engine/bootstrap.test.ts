/** Run: npx tsx --test src/lib/engine/bootstrap.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { bootstrapFacts, bootstrapLead, bootstrapWebinarJoinedAt, needsCloseCallHistory, type BootstrapInput } from "./bootstrap.js";
import { evaluate } from "./evaluate.js";
import { day, hr, lead, set, T0 } from "./testkit.js";

const NOW = T0;

function input(over: Partial<BootstrapInput> = {}): BootstrapInput {
  const { webinarJoinedAt: _j, connections: _c, ...rest } = lead();
  return { ...rest, webinarPipeline: null, webinarRegisteredAt: null, webinarDate: null, crmConnections: [], ...over };
}
const placed = (i: BootstrapInput) => bootstrapLead(i, NOW).evaluation.enter.map((e) => e.listId).sort();

test("a 10-day-old organic lead lands on Organic 7–30", () => {
  assert.deepEqual(placed(input({ createdAt: NOW - day(10), source: "Organic" })), ["organic730"]);
});

test("a past booking with no outcome lands on no list", () => {
  const i = input({ createdAt: NOW - day(40), sets: [set({ status: "Demo Booked", setAt: NOW - day(30), demoAt: NOW - day(25) })] });
  assert.deepEqual(placed(i), []);
});

test("Urgent and Speed To Lead hold only leads from the last 3 minutes and 24 hours", () => {
  assert.deepEqual(placed(input({ createdAt: NOW - 60_000 })), ["urgent"]);
  assert.deepEqual(placed(input({ createdAt: NOW - hr(5) })), ["stl"]);
  assert.deepEqual(placed(input({ createdAt: NOW - hr(25) })), ["organic7"]);
});

test("a connection after the latest arrival keeps the lead out of the flow; one before the latest return doesn't", () => {
  // From the CRM's own call records.
  assert.deepEqual(placed(input({ createdAt: NOW - day(10), crmConnections: [NOW - day(9)] })), []);
  // From the Close call history pull.
  assert.deepEqual(placed(input({ createdAt: NOW - day(10), closeConnections: [NOW - day(9)] })), []);
  // Before the latest return: doesn't block.
  const back = input({ createdAt: NOW - day(60), returns: [NOW - day(3)], crmConnections: [NOW - day(50)], closeConnections: [NOW - day(55)] });
  assert.deepEqual(placed(back), ["organic7"]);
  // After the latest return: blocks.
  assert.deepEqual(placed({ ...back, closeConnections: [NOW - day(2)] }), []);
});

test("a lead whose latest arrival is within 30 days gets its Close call history checked", () => {
  assert.equal(needsCloseCallHistory(input({ createdAt: NOW - day(29) }), NOW), true);
  assert.equal(needsCloseCallHistory(input({ createdAt: NOW - day(30) + 1 }), NOW), true);
  assert.equal(needsCloseCallHistory(input({ createdAt: NOW - day(30) }), NOW), false);
  assert.equal(needsCloseCallHistory(input({ createdAt: NOW - day(200) }), NOW), false);
  // An old lead with a recent return, self-booking or webinar registration is checked.
  assert.equal(needsCloseCallHistory(input({ createdAt: NOW - day(200), returns: [NOW - day(5)] }), NOW), true);
  assert.equal(needsCloseCallHistory(input({ createdAt: NOW - day(200), sets: [set({ bookedVia: "calendly", setAt: NOW - day(4), demoAt: NOW + day(2) })] }), NOW), true);
  assert.equal(needsCloseCallHistory(input({ createdAt: NOW - day(200), webinarPipeline: "Registered", webinarRegisteredAt: NOW - day(6) }), NOW), true);
});

test("webinar_joined_at: the registration time, else the Webinar Date field, else date_created", () => {
  const base = { createdAt: NOW - day(20), webinarPipeline: "VIP Registered", webinarRegisteredAt: NOW - day(3), webinarDate: NOW - day(2) };
  assert.equal(bootstrapWebinarJoinedAt(base), NOW - day(3));
  assert.equal(bootstrapWebinarJoinedAt({ ...base, webinarRegisteredAt: null }), NOW - day(2));
  assert.equal(bootstrapWebinarJoinedAt({ ...base, webinarRegisteredAt: null, webinarDate: null }), NOW - day(20));
  assert.equal(bootstrapWebinarJoinedAt({ ...base, webinarPipeline: "Attended" }), null);
  assert.equal(bootstrapWebinarJoinedAt({ ...base, webinarPipeline: null }), null);
  // A registrant from 3 days ago lands on Webinar Opt-In/NS.
  assert.deepEqual(placed(input({ createdAt: NOW - day(20), webinarPipeline: "Registered", webinarRegisteredAt: NOW - day(3) })), ["web_optin"]);
});

test("go-live uses the same rules as live", () => {
  const i = input({ createdAt: NOW - day(12), campaignName: "7FRT Lifetime", sets: [set({ status: "No Show", setAt: NOW - day(8), demoAt: NOW - day(6) })] });
  const { facts, evaluation } = bootstrapLead(i, NOW);
  assert.deepEqual(facts, bootstrapFacts(i));
  assert.deepEqual(evaluation, evaluate(facts, [], NOW));
  assert.deepEqual(evaluation.enter.map((e) => e.listId).sort(), ["frt7", "nscars"]);
});

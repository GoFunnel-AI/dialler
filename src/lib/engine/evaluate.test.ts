/** Run: npx tsx --test src/lib/engine/evaluate.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CHAIN_END_MS,
  FIRST_WEEK_END_MS,
  RGA_DELAY_MS,
  SHOW_NO_CLOSE_DELAY_MS,
  SPEED_TO_LEAD_END_MS,
  URGENT_WINDOW_MS,
  WEBINAR_CHAIN_END_MS,
  WEBINAR_LIST_END_MS,
  WEBINAR_UNDER7_END_MS,
} from "./constants.js";
import { evaluate } from "./evaluate.js";
import type { LeadFacts } from "./facts.js";
import type { ListId } from "./lists.js";
import { day, hr, lead, lists, min, set, T0 } from "./testkit.js";

/** Just before, at, and just after a boundary. */
function boundary(name: string, facts: LeadFacts, at: number, before: ListId[], after: ListId[]) {
  assert.deepEqual(lists(facts, at - 1), before, `${name}: just before`);
  assert.deepEqual(lists(facts, at), after, `${name}: at`);
  assert.deepEqual(lists(facts, at + 1), after, `${name}: just after`);
}

test("the named boundaries are the plan's numbers", () => {
  assert.equal(URGENT_WINDOW_MS, min(3));
  assert.equal(SPEED_TO_LEAD_END_MS, hr(24));
  assert.equal(FIRST_WEEK_END_MS, day(8));
  assert.equal(CHAIN_END_MS, day(30));
  assert.equal(WEBINAR_LIST_END_MS, day(7));
  assert.equal(WEBINAR_UNDER7_END_MS, day(14));
  assert.equal(WEBINAR_CHAIN_END_MS, day(30));
  assert.equal(SHOW_NO_CLOSE_DELAY_MS, day(14));
  assert.equal(RGA_DELAY_MS, day(14));
});

test("boundary 3 m: Urgent → Speed To Lead", () => {
  boundary("A+3m", lead(), T0 + min(3), ["urgent"], ["stl"]);
  assert.deepEqual(lists(lead(), T0), ["urgent"]);
});

test("boundary 24 h: Speed To Lead → Organic <7 (standard), Resource Opt-Ins (opt-in), Direct Bookings (self-booker)", () => {
  boundary("A+24h standard", lead(), T0 + hr(24), ["stl"], ["organic7"]);
  boundary("A+24h opt-in", lead({ source: "Lead Magnet" }), T0 + hr(24), ["stl"], ["optin"]);
  const booker = lead({ sets: [set({ bookedVia: "calendly", setAt: T0, demoAt: T0 + day(5) })] });
  boundary("A+24h self-booker", booker, T0 + hr(24), ["stl"], ["direct"]);
});

test("boundary A+8d: <7 → 7–30, Resource Opt-Ins → 7–30", () => {
  boundary("A+8d standard", lead(), T0 + day(8), ["organic7"], ["organic730"]);
  boundary("A+8d opt-in", lead({ source: "Lead Magnet" }), T0 + day(8), ["optin"], ["organic730"]);
});

test("boundary A+30d: 7–30 → no list", () => {
  boundary("A+30d", lead(), T0 + day(30), ["organic730"], []);
  boundary("A+30d opt-in", lead({ source: "Lead Magnet" }), T0 + day(30), ["organic730"], []);
});

test("boundaries J+7d, J+14d, J+30d on the webinar path", () => {
  const web = lead({ createdAt: T0 - day(3), webinarJoinedAt: T0 });
  boundary("J+7d", web, T0 + day(7), ["web_optin"], ["organic7"]);
  boundary("J+14d", web, T0 + day(14), ["organic7"], ["organic730"]);
  boundary("J+30d", web, T0 + day(30), ["organic730"], []);
});

test("boundary demo+14d: showed, not won → Show No Close 14+", () => {
  const showed = lead({ createdAt: T0 - day(30), sets: [set({ setAt: T0 - day(5), demoAt: T0, status: "Demo Completed" })] });
  boundary("demo+14d", showed, T0 + day(14), [], ["snc14"]);
});

test("boundary won+14d: won → RGA Signed Clients", () => {
  const won = lead({ createdAt: T0 - day(30), wonAt: T0, sets: [set({ setAt: T0 - day(5), demoAt: T0, status: "Won" })] });
  boundary("won+14d", won, T0 + day(14), [], ["rga"]);
});

test("enter and exit are the difference between the current memberships and the target", () => {
  const f = lead();
  const r1 = evaluate(f, [], T0 + min(1));
  assert.deepEqual(r1.enter, [{ listId: "urgent", group: "flow", dueExitAt: T0 + min(3) }]);
  assert.deepEqual(r1.exit, []);

  const r2 = evaluate(f, [{ listId: "urgent" }], T0 + min(2));
  assert.deepEqual([r2.enter, r2.exit], [[], []]);

  const r3 = evaluate(f, [{ listId: "urgent" }], T0 + min(3));
  assert.deepEqual(r3.enter, [{ listId: "stl", group: "flow", dueExitAt: T0 + hr(24) }]);
  assert.deepEqual(r3.exit, [{ listId: "urgent", reason: "rules" }]);
});

test("groups: chain and post lists are `flow`, webinar lists `webinar`, 7FRT none", () => {
  const f = lead({ webinarJoinedAt: T0, campaignName: "7FRT Lifetime" });
  const r = evaluate(f, [], T0 + min(1));
  assert.deepEqual(
    r.enter.map((e) => [e.listId, e.group]).sort(),
    [["frt7", null], ["urgent", "flow"], ["web_optin", "webinar"]],
  );
});

test("nextDueAt is the next boundary that can change the answer", () => {
  assert.equal(evaluate(lead(), [], T0 + min(1)).nextDueAt, T0 + min(3));
  assert.equal(evaluate(lead(), [], T0 + hr(1)).nextDueAt, T0 + hr(24));
  assert.equal(evaluate(lead(), [], T0 + day(2)).nextDueAt, T0 + day(8));
  assert.equal(evaluate(lead(), [], T0 + day(9)).nextDueAt, T0 + day(30));
  assert.equal(evaluate(lead(), [], T0 + day(31)).nextDueAt, null);
  assert.equal(evaluate(lead({ dnc: true }), [], T0 + min(1)).nextDueAt, null);
  // A self-booker on Direct Bookings is due again when the call time passes.
  const booker = lead({ sets: [set({ bookedVia: "calendly", setAt: T0, demoAt: T0 + day(3) })] });
  assert.equal(evaluate(booker, [], T0 + day(2)).nextDueAt, T0 + day(3));
  // A claim is due again when it ends.
  const claimed = lead({ claim: { by: "Marcus Bell", at: T0 + hr(30), until: T0 + hr(78) } });
  assert.equal(evaluate(claimed, [], T0 + day(2)).nextDueAt, T0 + hr(78));
});

test("derived facts for crm_engine_leads", () => {
  const f = lead({ source: null, campaignName: "PAID // L&S // Existing Agencies", funnelsEntered: [{ name: "lead-magnet:Agency Roadmap", at: T0 }] });
  const d = evaluate(f, [], T0 + min(1)).derived;
  assert.deepEqual(d, {
    arrivedAt: T0,
    arrivalKind: "first",
    path: "optin",
    paid: true,
    labelSource: "campaign_name",
    optedInto: "Agency Roadmap",
    webinarJoinedAt: null,
    inFlow: true,
  });
});

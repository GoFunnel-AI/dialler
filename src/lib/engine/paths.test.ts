/** Run: npx tsx --test src/lib/engine/paths.test.ts — full paths, arrival order, old sets and exits, webinar. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "./evaluate.js";
import type { LeadFacts } from "./facts.js";
import type { ListId } from "./lists.js";
import { day, hr, lead, lists, min, set, T0 } from "./testkit.js";

/** Walk a lead through time: each step is [time, the lists it should be on]. */
function walk(name: string, facts: LeadFacts, steps: [number, ListId[]][]) {
  for (const [at, want] of steps) assert.deepEqual(lists(facts, at), [...want].sort(), `${name} at +${(at - T0) / 60_000} min`);
}

// --- Full paths ---

test("new lead: Urgent → Speed To Lead → <7 → 7–30 → no list", () => {
  walk("new lead", lead(), [
    [T0 + min(1), ["urgent"]],
    [T0 + hr(1), ["stl"]],
    [T0 + day(2), ["organic7"]],
    [T0 + day(10), ["organic730"]],
    [T0 + day(31), []],
  ]);
});

test("opt-in: Urgent → Speed To Lead → Resource Opt-Ins → 7–30 at day 8", () => {
  walk("opt-in", lead({ source: "Lead Magnet" }), [
    [T0 + min(1), ["urgent"]],
    [T0 + hr(1), ["stl"]],
    [T0 + day(2), ["optin"]],
    [T0 + day(8), ["organic730"]],
    [T0 + day(31), []],
  ]);
});

test("an opt-in whose Source says paid: Resource Opt-Ins, then Paid 7–30 (§8.16 default)", () => {
  walk("paid opt-in", lead({ source: "Paid Lead Magnet" }), [
    [T0 + day(2), ["optin"]],
    [T0 + day(9), ["paid730"]],
  ]);
});

test("self-booker (Calendly sync): Urgent → Speed To Lead → Direct Bookings; leaves when the call time passes", () => {
  const f = lead({ sets: [set({ bookedVia: "calendly", setAt: T0, demoAt: T0 + day(5) })] });
  walk("self-booker", f, [
    [T0 + min(1), ["urgent"]],
    [T0 + hr(1), ["stl"]],
    [T0 + day(2), ["direct"]],
    [T0 + day(5) - 1, ["direct"]],
    [T0 + day(5), []],
    [T0 + day(10), []], // never on <7 / 7–30 afterwards
  ]);
});

test("self-booker leaves Direct Bookings when triaged (disposition, or bookedVia switched to setter)", () => {
  const triaged = lead({ sets: [set({ bookedVia: "calendly", triaged: true, setAt: T0, demoAt: T0 + day(5) })] });
  const switched = lead({ sets: [set({ bookedVia: "setter", setAt: T0, demoAt: T0 + day(5) })] });
  for (const f of [triaged, switched]) {
    assert.deepEqual(lists(f, T0 + day(2)), []);
    const r = evaluate(f, [{ listId: "direct" }], T0 + day(2));
    assert.deepEqual(r.exit, [{ listId: "direct", reason: "booked" }]);
  }
});

test("self-booker leaves when the booking changes (cancelled)", () => {
  const f = lead({ sets: [set({ bookedVia: "calendly", status: "Cancelled", setAt: T0, demoAt: T0 + day(5) })] });
  assert.deepEqual(lists(f, T0 + day(2)), ["nscars"]);
});

test("Close-only booking: off every list (§8.8 default)", () => {
  const f = lead({ sets: [set({ bookedVia: null, setAt: T0 + min(1), demoAt: T0 + day(3) })] });
  walk("close-only", f, [
    [T0 + min(2), []],
    [T0 + hr(1), []],
    [T0 + day(2), []],
  ]);
  const r = evaluate(f, [{ listId: "urgent" }], T0 + min(2));
  assert.deepEqual(r.exit, [{ listId: "urgent", reason: "booked" }]);
});

// --- Arrival order ---

test("webinar registration, then a later opt-in return: Urgent → Speed To Lead → Resource Opt-Ins; off the webinar list", () => {
  const R = T0 + day(3);
  const f = lead({ source: null, webinarJoinedAt: T0, returns: [R], funnelsEntered: [{ name: "lead-magnet:Agency Roadmap", at: R }] });
  assert.deepEqual(lists(lead({ source: null, webinarJoinedAt: T0 }), R - hr(1)), ["web_optin"]);
  walk("webinar then opt-in", f, [
    [R + min(1), ["urgent"]],
    [R + hr(1), ["stl"]],
    [R + day(2), ["optin"]],
    [R + day(8), ["organic730"]],
  ]);
  assert.deepEqual(evaluate(f, [{ listId: "web_optin" }], R + min(1)).exit, [{ listId: "web_optin", reason: "rules" }]);
});

test("opt-in, then a later webinar registration: Urgent + Speed To Lead + Opt-In/NS for 24 hours, then the webinar timing", () => {
  const J = T0 + day(5);
  const f = lead({ source: "Lead Magnet", webinarJoinedAt: J });
  assert.deepEqual(lists(lead({ source: "Lead Magnet" }), J - hr(1)), ["optin"]);
  walk("opt-in then webinar", f, [
    [J + min(1), ["urgent", "web_optin"]],
    [J + hr(1), ["stl", "web_optin"]],
    [J + day(2), ["web_optin"]],
    [J + day(8), ["organic7"]],
    [J + day(15), ["organic730"]],
    [J + day(31), []],
  ]);
});

// --- Old sets and exits ---

const oldNoShow = () => set({ status: "No Show", bookedVia: "setter", setAt: T0 - day(10), demoAt: T0 - day(9) });

test("old no-show, then a self-booking: fresh arrival at setAt, the old set ignored, off NS/CA/RS while in the flow", () => {
  const before = lead({ createdAt: T0 - day(20), sets: [oldNoShow()] });
  assert.deepEqual(lists(before, T0 - day(1)), ["nscars"]);
  const f = lead({ createdAt: T0 - day(20), sets: [oldNoShow(), set({ bookedVia: "calendly", setAt: T0, demoAt: T0 + day(4) })] });
  walk("no-show then self-booking", f, [
    [T0 + min(1), ["urgent"]],
    [T0 + hr(1), ["stl"]],
    [T0 + day(2), ["direct"]],
  ]);
  assert.deepEqual(evaluate(f, [{ listId: "nscars" }], T0 + min(1)).exit, [{ listId: "nscars", reason: "rules" }]);
});

test("old no-show, then a webinar registration: the same, via the webinar path", () => {
  const f = lead({ createdAt: T0 - day(20), sets: [oldNoShow()], webinarJoinedAt: T0 });
  walk("no-show then webinar", f, [
    [T0 + min(1), ["urgent", "web_optin"]],
    [T0 + hr(1), ["stl", "web_optin"]],
    [T0 + day(3), ["web_optin"]],
    [T0 + day(8), ["organic7"]],
    [T0 + day(15), ["organic730"]],
    // Once the flow is over, the old no-show applies again.
    [T0 + day(31), ["nscars"]],
  ]);
});

test("a return goes back to Urgent; a connection before the return doesn't block, one after does", () => {
  const R = T0 + day(40);
  const f = lead({ returns: [R], connections: [T0 + hr(2)] });
  assert.deepEqual(lists(f, R + min(1)), ["urgent"]);
  const after = lead({ returns: [R], connections: [T0 + hr(2), R + min(1)] });
  assert.deepEqual(lists(after, R + min(2)), []);
  assert.deepEqual(evaluate(after, [{ listId: "urgent" }], R + min(2)).exit, [{ listId: "urgent", reason: "connected" }]);
});

test("a return doesn't go back to Urgent when the lead has a set (§8.9 default)", () => {
  const R = T0 + day(40);
  const f = lead({ returns: [R], sets: [set({ status: "Demo Completed", setAt: T0 + day(1), demoAt: T0 + day(2) })] });
  assert.deepEqual(lists(f, R + min(1)), ["snc14"]);
});

test("Bad Fit, Not Interested or Unqualified, then a new opt-in: the lead stays out (§8.10 default)", () => {
  for (const status of ["Bad Fit", "Not Interested", "Unqualified"]) {
    const R = T0 + day(10);
    const f = lead({ exitStatus: status, returns: [R], funnelsEntered: [{ name: "lead-magnet:Agency Roadmap", at: R }] });
    assert.deepEqual(lists(f, R + min(1)), [], status);
    assert.deepEqual(evaluate(f, [{ listId: "organic730" }], R + min(1)).exit, [{ listId: "organic730", reason: "exit_status" }], status);
  }
  // Back once the status changes.
  assert.deepEqual(lists(lead({ exitStatus: "Qualified" }), T0 + min(1)), ["urgent"]);
});

test("Do Not Call and gone: off every list, Nurture and 7FRT included", () => {
  const claim = { by: "Marcus Bell", at: T0 + hr(1), until: T0 + hr(49) };
  for (const [over, reason] of [[{ dnc: true }, "dnc"], [{ gone: true }, "gone"]] as const) {
    const f = lead({ ...over, campaignName: "7FRT", claim });
    assert.deepEqual(lists(f, T0 + hr(2)), []);
    const r = evaluate(f, [{ listId: "frt7" }, { listId: "nurture", owner: "Marcus Bell" }], T0 + hr(2));
    assert.deepEqual(r.exit.map((e) => e.reason), [reason, reason]);
  }
});

// --- Webinar ---

test("webinar lead: Urgent/Speed To Lead + Opt-In/NS together for 24 hours, then Opt-In/NS until J+7d, then <7 until J+14d, then 7–30", () => {
  walk("webinar", lead({ webinarJoinedAt: T0 }), [
    [T0 + min(1), ["urgent", "web_optin"]],
    [T0 + hr(23), ["stl", "web_optin"]],
    [T0 + day(1), ["web_optin"]],
    [T0 + day(6), ["web_optin"]],
    [T0 + day(7), ["organic7"]],
    [T0 + day(14), ["organic730"]],
    [T0 + day(30), []],
  ]);
});

test("webinar self-booker: Urgent/Speed To Lead + Webinar Direct for 24 hours, then Webinar Direct until J+7d, then no list (§8a.19)", () => {
  const S = T0 + day(1);
  const f = lead({ webinarJoinedAt: T0, sets: [set({ bookedVia: "calendly", setAt: S, demoAt: T0 + day(20) })] });
  assert.deepEqual(lists(lead({ webinarJoinedAt: T0 }), S - hr(1)), ["stl", "web_optin"]);
  walk("webinar self-booker", f, [
    [S + min(1), ["urgent", "web_direct"]],
    [S + hr(1), ["stl", "web_direct"]],
    [S + day(2), ["web_direct"]],
    [T0 + day(7) - 1, ["web_direct"]],
    // Still untriaged with the call ahead at J+7d: no list, NOT Direct Bookings (§8a.19, option b).
    [T0 + day(7), []],
    // Never on <7 or 7–30 while the booking is live.
    [T0 + day(8), []],
    [T0 + day(15), []],
  ]);
  const r = evaluate(f, [{ listId: "web_direct" }], T0 + day(7));
  assert.deepEqual([r.enter, r.exit], [[], [{ listId: "web_direct", reason: "rules" }]]);
});

test("webinar self-booker: off Webinar Direct when triaged, or when the call time passes", () => {
  const S = T0 + day(1);
  const triaged = lead({ webinarJoinedAt: T0, sets: [set({ bookedVia: "calendly", triaged: true, setAt: S, demoAt: T0 + day(20) })] });
  assert.deepEqual(lists(triaged, S + day(2)), []);
  const soon = lead({ webinarJoinedAt: T0, sets: [set({ bookedVia: "calendly", setAt: S, demoAt: S + day(3) })] });
  assert.deepEqual(lists(soon, S + day(3) - 1), ["web_direct"]);
  assert.deepEqual(lists(soon, S + day(3)), []);
  assert.equal(evaluate(soon, [], S + day(2)).enter[0].dueExitAt, S + day(3));
});

test("a return while the lead's own self-booking is live and untriaged keeps path direct: Urgent → STL → Direct Bookings", () => {
  const booking = set({ bookedVia: "calendly", setAt: T0 + hr(1), demoAt: T0 + day(5) });
  const facts = lead({ sets: [booking], returns: [T0 + day(2)] });
  assert.equal(evaluate(facts, [], T0 + day(2) + min(1)).derived.path, "direct");
  walk("return with a live self-booking", facts, [
    [T0 + day(2) + min(1), ["urgent"]],
    [T0 + day(2) + hr(1), ["stl"]],
    [T0 + day(3) + min(1), ["direct"]],
    [T0 + day(5) + min(1), []],
  ]);
});

test("a return after the self-booking was triaged follows the return's own path", () => {
  const booking = set({ bookedVia: "calendly", triaged: true, setAt: T0 + hr(1), demoAt: T0 + day(5) });
  const facts = lead({ sets: [booking], returns: [T0 + day(2)] });
  assert.equal(evaluate(facts, [], T0 + day(2) + min(1)).derived.path, "standard");
});

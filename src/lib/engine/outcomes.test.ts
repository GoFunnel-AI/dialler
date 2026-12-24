/** Run: npx tsx --test src/lib/engine/outcomes.test.ts — connect, post-booking, 7FRT, claims. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "./evaluate.js";
import { groupOf } from "./lists.js";
import { day, hr, lead, lists, min, set, T0 } from "./testkit.js";

// --- Connect ---

test("an answer on any chain or webinar list takes the lead off all of them; 7FRT stays", () => {
  const f = lead({ webinarJoinedAt: T0, campaignName: "7FRT Lifetime", connections: [T0 + min(1)] });
  assert.deepEqual(lists(f, T0 + min(2)), ["frt7"]);
  const r = evaluate(f, [{ listId: "urgent" }, { listId: "web_optin" }, { listId: "frt7" }], T0 + min(2));
  assert.deepEqual(r.exit, [{ listId: "urgent", reason: "connected" }, { listId: "web_optin", reason: "connected" }]);
  assert.deepEqual(r.enter, []);
  // Still out later: no Speed To Lead, no <7.
  assert.deepEqual(lists(f, T0 + day(2)), ["frt7"]);
  assert.deepEqual(lists(f, T0 + day(9)), ["frt7"]);
});

test("a connect on Direct Bookings takes the self-booker off", () => {
  const f = lead({ sets: [set({ bookedVia: "calendly", setAt: T0, demoAt: T0 + day(5) })], connections: [T0 + day(2)] });
  assert.deepEqual(lists(f, T0 + day(2) + min(1)), []);
});

test("connected with no outcome: on no list (§8a.16)", () => {
  assert.deepEqual(lists(lead({ connections: [T0 + hr(3)] }), T0 + day(3)), []);
});

test("a setter booking after a connect: off everything while booked, then the post-booking list by outcome", () => {
  const booking = { bookedVia: "setter", setAt: T0 + hr(1), demoAt: T0 + day(2) };
  const conn = [T0 + hr(1)];
  assert.deepEqual(lists(lead({ connections: conn, sets: [set(booking)] }), T0 + day(1)), []);
  assert.deepEqual(lists(lead({ connections: conn, sets: [set({ ...booking, status: "No Show" })] }), T0 + day(3)), ["nscars"]);
  const showed = lead({ connections: conn, sets: [set({ ...booking, status: "Demo Completed" })] });
  assert.deepEqual(lists(showed, T0 + day(3)), []);
  assert.deepEqual(lists(showed, T0 + day(16)), ["snc14"]);
});

// --- Post-booking ---

test("no-show → NS/CA/RS; cancelled and rescheduled too; a rebook takes it off", () => {
  for (const status of ["No Show", "Cancelled", "Rescheduled"] as const) {
    const f = lead({ createdAt: T0 - day(10), sets: [set({ status, setAt: T0 - day(5), demoAt: T0 - day(1) })] });
    assert.deepEqual(lists(f, T0), ["nscars"], status);
  }
  const rebooked = lead({
    createdAt: T0 - day(10),
    sets: [set({ status: "No Show", setAt: T0 - day(5), demoAt: T0 - day(1) }), set({ setAt: T0, demoAt: T0 + day(2) })],
  });
  assert.deepEqual(lists(rebooked, T0 + hr(1)), []);
  assert.deepEqual(evaluate(rebooked, [{ listId: "nscars" }], T0 + hr(1)).exit, [{ listId: "nscars", reason: "booked" }]);
});

test("showed: no list for days 0–14, then Show No Close", () => {
  const f = lead({ createdAt: T0 - day(10), sets: [set({ status: "Demo Completed", setAt: T0 - day(5), demoAt: T0 })] });
  assert.deepEqual(lists(f, T0 + day(1)), []);
  assert.deepEqual(lists(f, T0 + day(13)), []);
  assert.deepEqual(lists(f, T0 + day(14)), ["snc14"]);
});

test("won → RGA at 14 days, and off NS/CA/RS or Show No Close", () => {
  const f = lead({ createdAt: T0 - day(10), wonAt: T0, sets: [set({ status: "Won", setAt: T0 - day(5), demoAt: T0 })] });
  assert.deepEqual(lists(f, T0 + day(1)), []);
  assert.deepEqual(lists(f, T0 + day(14)), ["rga"]);
  assert.deepEqual(lists(f, T0 + day(400)), ["rga"]);
  // No wonAt on the facts: the Won set's call time stands in.
  const noDate = lead({ createdAt: T0 - day(10), sets: [set({ status: "Won", setAt: T0 - day(5), demoAt: T0 })] });
  assert.deepEqual(lists(noDate, T0 + day(14)), ["rga"]);
  const r = evaluate(f, [{ listId: "snc14" }], T0 + day(1));
  assert.deepEqual(r.exit, [{ listId: "snc14", reason: "won" }]);
});

test("an answer on a post-booking list changes nothing", () => {
  const f = lead({ createdAt: T0 - day(10), sets: [set({ status: "No Show", setAt: T0 - day(5), demoAt: T0 - day(1) })], connections: [T0 + hr(1)] });
  assert.deepEqual(lists(f, T0 + hr(2)), ["nscars"]);
  assert.deepEqual(evaluate(f, [{ listId: "nscars" }], T0 + hr(2)).exit, []);
});

test("a past booking with no outcome is on no list (§8a.13)", () => {
  const f = lead({ createdAt: T0 - day(10), sets: [set({ status: "Demo Booked", setAt: T0 - day(5), demoAt: T0 - day(1) })] });
  assert.deepEqual(lists(f, T0), []);
});

test("a lead is never on the chain and a post-booking list at the same time", () => {
  const facts = [
    lead({ createdAt: T0 - day(20), sets: [set({ status: "No Show", setAt: T0 - day(10), demoAt: T0 - day(9) }), set({ bookedVia: "calendly", setAt: T0, demoAt: T0 + day(4) })] }),
    lead({ createdAt: T0 - day(20), sets: [set({ status: "No Show", setAt: T0 - day(10), demoAt: T0 - day(9) })], webinarJoinedAt: T0 }),
    lead({ createdAt: T0 - day(20), wonAt: T0 - day(15), returns: [T0] }),
  ];
  for (const f of facts) {
    for (let t = T0 - day(2); t < T0 + day(40); t += hr(6)) {
      const flow = evaluate(f, [], t).target.filter((h) => groupOf(h.listId) === "flow");
      assert.ok(flow.length <= 1, `two flow lists at ${t}: ${flow.map((h) => h.listId)}`);
    }
  }
});

// --- 7FRT ---

const frt = (over = {}) => lead({ createdAt: T0 - day(60), campaignName: "7FRT Lifetime", ...over });

test("7FRT runs alongside everything else", () => {
  const f = lead({ campaignName: "7FRT // agencies" });
  assert.deepEqual(lists(f, T0 + min(1)), ["frt7", "urgent"]);
  assert.deepEqual(lists(f, T0 + day(2)), ["frt7", "organic7"]);
  assert.deepEqual(lists(f, T0 + day(60)), ["frt7"]);
});

test("7FRT returns after a no-show, cancel, reschedule, showed-not-won, or a past booking with no outcome (§8.11 default)", () => {
  for (const status of ["No Show", "Cancelled", "Rescheduled", "Demo Completed", "Demo Booked"] as const) {
    const f = frt({ sets: [set({ status, setAt: T0 - day(5), demoAt: T0 - day(1) })] });
    assert.ok(lists(f, T0).includes("frt7"), status);
  }
});

test("7FRT is off while booked (a self-booking too) or won", () => {
  assert.deepEqual(lists(frt({ sets: [set({ setAt: T0 - day(1), demoAt: T0 + day(1) })] }), T0), []);
  const selfBooked = frt({ sets: [set({ bookedVia: "calendly", setAt: T0, demoAt: T0 + day(5) })] });
  assert.deepEqual(lists(selfBooked, T0 + min(1)), ["urgent"]);
  assert.deepEqual(evaluate(selfBooked, [{ listId: "frt7" }], T0 + min(1)).exit, [{ listId: "frt7", reason: "booked" }]);
  assert.deepEqual(lists(frt({ wonAt: T0 - day(20) }), T0), ["rga"]);
});

// --- Claims ---

const claim = (at: number, by = "Marcus Bell") => ({ by, at, until: at + hr(48) });

test("a claim puts the lead on the claimant's Nurture list only", () => {
  const f = lead({ campaignName: "7FRT", claim: claim(T0 + hr(1)) });
  const r = evaluate(f, [{ listId: "stl" }, { listId: "frt7" }], T0 + hr(2));
  assert.deepEqual(r.target, [{ listId: "nurture", dueExitAt: T0 + hr(49), owner: "Marcus Bell" }]);
  assert.deepEqual(r.enter, [{ listId: "nurture", group: null, dueExitAt: T0 + hr(49), owner: "Marcus Bell" }]);
  assert.deepEqual(r.exit, [{ listId: "stl", reason: "claimed" }, { listId: "frt7", reason: "claimed" }]);
});

test("a claim on a booked lead still shows on the claimant's Nurture list", () => {
  const f = lead({ claim: claim(T0 + hr(1)), sets: [set({ setAt: T0 + hr(1), demoAt: T0 + day(3) })] });
  assert.deepEqual(lists(f, T0 + hr(2)), ["nurture"]);
});

test("when the claim ends: no list by default; NS/CA/RS after a no-show; 7FRT for a 7FRT lead", () => {
  const end = T0 + hr(49);
  const plain = lead({ claim: claim(T0 + hr(1)) });
  assert.deepEqual(lists(plain, end - 1), ["nurture"]);
  assert.deepEqual(lists(plain, end), []); // a claim counts as a connection: no Speed To Lead / <7
  assert.deepEqual(lists(plain, T0 + day(9)), []);
  assert.deepEqual(evaluate(plain, [{ listId: "nurture", owner: "Marcus Bell" }], end).exit, [{ listId: "nurture", reason: "claim_ended", owner: "Marcus Bell" }]);

  const noShow = lead({ claim: claim(T0 + hr(1)), sets: [set({ status: "No Show", setAt: T0 + hr(1), demoAt: T0 + hr(20) })] });
  assert.deepEqual(lists(noShow, end), ["nscars"]);

  assert.deepEqual(lists(lead({ campaignName: "7FRT", claim: claim(T0 + hr(1)) }), end), ["frt7"]);
});

test("a new claim by another setter moves Nurture to them", () => {
  const f = lead({ claim: claim(T0 + day(3), "Priya Shah") });
  const r = evaluate(f, [{ listId: "nurture", owner: "Marcus Bell" }], T0 + day(3) + hr(1));
  assert.deepEqual(r.exit, [{ listId: "nurture", reason: "claimed", owner: "Marcus Bell" }]);
  assert.deepEqual(r.enter.map((e) => [e.listId, e.owner]), [["nurture", "Priya Shah"]]);
});

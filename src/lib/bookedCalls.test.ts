import { test } from "node:test";
import assert from "node:assert/strict";
import { bookedCallsForLead, callDate, callWhen, headlineCall } from "./bookedCalls";
import type { Opportunity, OppStatus } from "../types";

// Tue 22 Dec 2026, 12:00 PM ET
const NOW = new Date("2026-12-22T17:00:00.000Z");

const set = (id: string, demoAt: string, status: OppStatus = "Demo Booked", leadId = "l1") =>
  ({ id, leadId, status, demoAt, setAt: "2026-12-20T15:00:00.000Z" }) as Opportunity;

const calls = (...sets: Opportunity[]) => bookedCallsForLead("l1", sets, NOW);
/** Newer ICU versions put a narrow no-break space before AM/PM. */
const plain = (s: string) => s.replace(/\s/g, " ");
const pill = (...sets: Opportunity[]) => {
  const h = headlineCall(calls(...sets));
  return h && [h.call.id, h.call.upcoming ? "green" : "orange", h.label, plain(callWhen(h.call.at, NOW))];
};

test("no booked call: no pill (another lead's call, a Lost deal and a missing time don't count)", () => {
  assert.equal(pill(), null);
  assert.equal(
    pill(set("other", "2026-12-23T15:00:00.000Z", "Demo Booked", "l2"), set("lost", "2026-12-23T15:00:00.000Z", "Lost"), set("blank", "")),
    null,
  );
});

test("a future call is green, a past one orange", () => {
  assert.deepEqual(pill(set("a", "2026-12-23T15:00:00.000Z")), ["a", "green", "Call Booked", "Tomorrow 10:00 AM ET"]);
  assert.deepEqual(pill(set("a", "2026-12-21T19:00:00.000Z")), ["a", "orange", "Call Booked", "Yesterday 2:00 PM ET"]);
});

test("with both, the pill names the next call; the list is upcoming soonest first, then past newest first", () => {
  const sets = [
    set("old", "2026-12-10T15:00:00.000Z", "No Show"),
    set("later", "2026-12-30T15:00:00.000Z"),
    set("recent", "2026-12-21T15:00:00.000Z", "Demo Completed"),
    set("next", "2026-12-23T15:00:00.000Z"),
  ];
  assert.equal(pill(...sets)?.[0], "next");
  assert.deepEqual(calls(...sets).map((c) => c.id), ["next", "later", "recent", "old"]);
});

test("a cancelled or rescheduled call is never upcoming and gives way to a real one", () => {
  for (const status of ["Cancelled", "Rescheduled"] as const) {
    const off = set("off", "2026-12-23T15:00:00.000Z", status);
    assert.deepEqual(pill(off), ["off", "orange", `Call ${status}`, "Tomorrow 10:00 AM ET"]);
    assert.equal(pill(off, set("held", "2026-12-10T15:00:00.000Z", "Demo Completed"))?.[0], "held");
    assert.equal(pill(off, set("new", "2026-12-30T15:00:00.000Z"))?.[0], "new");
  }
});

test("green turns orange at the call's start time", () => {
  const sets = [set("a", "2026-12-22T17:00:00.000Z")];
  assert.equal(bookedCallsForLead("l1", sets, new Date("2026-12-22T16:59:59.000Z"))[0]?.upcoming, true);
  assert.equal(bookedCallsForLead("l1", sets, new Date("2026-12-22T17:00:00.000Z"))[0]?.upcoming, false);
});

test("days follow the Eastern calendar, whatever time zone the viewer is in", () => {
  const before = process.env.TZ;
  try {
    for (const tz of ["America/Los_Angeles", "America/New_York", "Africa/Cairo", "Asia/Tokyo"]) {
      process.env.TZ = tz;
      const at = (iso: string, now: string | Date = NOW) => plain(callWhen(iso, new Date(now)));
      assert.equal(at("2026-12-23T04:59:00.000Z"), "Today 11:59 PM ET", tz);
      assert.equal(at("2026-12-23T05:00:00.000Z"), "Tomorrow 12:00 AM ET", tz);
      // The same call, one minute before and at midnight ET.
      assert.equal(at("2026-12-23T15:00:00.000Z", "2026-12-23T04:59:00.000Z"), "Tomorrow 10:00 AM ET", tz);
      assert.equal(at("2026-12-23T15:00:00.000Z", "2026-12-23T05:00:00.000Z"), "Today 10:00 AM ET", tz);
      assert.equal(at("2026-12-30T15:00:00.000Z"), "Wed 30 Dec 10:00 AM ET", tz);
      assert.equal(callDate("2027-01-04T15:00:00.000Z", NOW), "Mon 4 Jan 2027", tz);
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

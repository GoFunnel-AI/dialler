import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCalendarEvents, etDayLabel, etWeekRangeLabel, eventsInWeek, matchesFilter, withGoogleCalls } from "./calendar";
import { emptyEntities } from "./crmRecords";
import { confirmationPatch } from "./sets";
import type { CrmState, Lead, Opportunity } from "../types";

const state = (leads: Partial<Lead>[], opportunities: Partial<Opportunity>[]) =>
  ({ ...emptyEntities(), leads, opportunities }) as unknown as CrmState;

test("no saved sets: an empty calendar (no made-up meetings or blocks)", () => {
  assert.deepEqual(buildCalendarEvents(state([], [])), []);
});

test("one booking per saved set with a call time (held ones greyed); the closer is the lead's closer, never its owner", () => {
  const events = buildCalendarEvents(
    state(
      [{ id: "l1", name: "Dana Ortiz", setter: "Raff Talbot", owner: "Raff Talbot", closer: "" }],
      [
        { id: "o1", leadId: "l1", status: "Demo Booked", demoAt: "2026-12-23T19:00:00.000Z", setAt: "2026-12-22T15:00:00Z", bookedVia: "setter" },
        { id: "o2", leadId: "l1", status: "Won", demoAt: "2026-12-24T19:00:00.000Z", setAt: "2026-12-22T15:00:00Z" },
        { id: "o3", leadId: "l1", status: "Demo Booked", demoAt: "", setAt: "2026-12-22T15:00:00Z" },
        { id: "o4", leadId: "missing", status: "Demo Booked", demoAt: "2026-12-23T19:00:00.000Z", setAt: "2026-12-22T15:00:00Z" },
      ],
    ),
  );
  assert.deepEqual(
    events.map((e) => [e.oppId, e.type, e.setter, e.closer, e.title]),
    [
      ["o1", "booking-triaged", "Raff Talbot", "", "Dana Ortiz · Raff"],
      ["o2", "booking-closed", "Raff Talbot", "", "Dana Ortiz · Raff"],
    ],
  );
});

test("a closed (Won) set stays on the calendar, greyed like any held call; a Lost deal with no call does not", () => {
  const events = buildCalendarEvents(
    state(
      [{ id: "l1", name: "Dana Ortiz", setter: "Raff Talbot", closer: "" }],
      [
        { id: "won", leadId: "l1", status: "Won", demoAt: "2026-12-23T16:00:00.000Z", setAt: "2026-12-22T15:00:00Z", bookedVia: "setter" },
        { id: "lost", leadId: "l1", status: "Lost", demoAt: "2026-12-24T16:00:00.000Z", setAt: "2026-12-22T15:00:00Z" },
      ],
    ),
  );
  assert.deepEqual(events.map((e) => [e.oppId, e.type, e.edge, e.oppStatus]), [["won", "booking-closed", "edge-closed", "Won"]]);
});

test("the confirmed / unconfirmed edge reads confirmationStatus first, so a confirmed Calendly booking turns green", () => {
  const calendly = { leadId: "l1", status: "Demo Booked", demoAt: "2026-12-28T16:00:00.000Z", setAt: "2026-12-22T15:00:00Z", bookedVia: "calendly", confirmed: false, confirmationStatus: "Unconfirmed" } as const;
  const edges = (opps: Partial<Opportunity>[]) =>
    buildCalendarEvents(state([{ id: "l1", name: "Dana Ortiz", setter: "", closer: "" }], opps)).map((e) => [e.oppId, e.edge, e.confirmed]);
  assert.deepEqual(
    edges([
      { id: "new", ...calendly },
      // What the old Confirm button saved: still Unconfirmed, as the Unconfirmed view sees it.
      { id: "old-confirm", ...calendly, confirmed: true },
      { id: "confirmed", ...calendly, ...confirmationPatch() },
      // An older set with only the boolean.
      { id: "bool-only", ...calendly, confirmed: false, confirmationStatus: undefined },
      { id: "no-fields", ...calendly, confirmed: undefined, confirmationStatus: undefined },
    ]),
    [
      ["new", "edge-unconfirmed", false],
      ["old-confirm", "edge-unconfirmed", false],
      ["confirmed", "edge-confirmed", true],
      ["bool-only", "edge-unconfirmed", false],
      ["no-fields", "edge-confirmed", true],
    ],
  );
});

test("the day and week labels show the same date whatever time zone the viewer is in", () => {
  const before = process.env.TZ;
  try {
    for (const tz of ["America/Los_Angeles", "America/New_York", "Africa/Cairo", "Asia/Tokyo"]) {
      process.env.TZ = tz;
      assert.equal(etDayLabel({ y: 2026, m: 12, d: 22 }), "Tue, Dec 22", tz);
      assert.equal(etWeekRangeLabel({ y: 2026, m: 12, d: 21 }, { y: 2026, m: 12, d: 27 }), "Dec 21 – Dec 27, 2026", tz);
    }
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
});

test("phone setter, DM setter and older outbound sets all get the Outbound colour", () => {
  const vias = ["phoneSetter", "dmSetter", "outbound", "direct", "setter"] as const;
  const events = buildCalendarEvents(
    state(
      [{ id: "l1", name: "Dana Ortiz", setter: "Raff Talbot", closer: "" }],
      vias.map((bookedVia) => ({ id: bookedVia, leadId: "l1", status: "Demo Booked", demoAt: "2026-12-23T16:00:00.000Z", bookedVia })),
    ),
  );
  assert.deepEqual(
    events.map((e) => [e.bookedVia, e.type]),
    [
      ["phoneSetter", "booking-outbound"],
      ["dmSetter", "booking-outbound"],
      ["outbound", "booking-outbound"],
      ["direct", "booking-direct"],
      ["setter", "booking-triaged"],
    ],
  );
});

test("a call with its own closer shows under them, not under the lead's closer", () => {
  const events = buildCalendarEvents(
    state(
      [{ id: "l1", name: "Dana Ortiz", setter: "", closer: "Raff Talbot" }],
      [
        { id: "own", leadId: "l1", status: "Demo Booked", demoAt: "2026-12-23T16:00:00.000Z", setAt: "2026-12-22T15:00:00Z", closer: "Sam Lee" },
        { id: "lead", leadId: "l1", status: "Demo Booked", demoAt: "2026-12-24T16:00:00.000Z", setAt: "2026-12-22T15:00:00Z" },
      ],
    ),
  );
  assert.deepEqual(events.map((e) => [e.oppId, e.closer]), [["own", "Sam Lee"], ["lead", "Raff Talbot"]]);
});

test("Google Calendar calls are added, but not one the closer already has at that time", () => {
  const sets = (status: string) =>
    buildCalendarEvents(
      state(
        [{ id: "l1", name: "Dana Ortiz", setter: "", closer: "Sam Lee" }],
        [{ id: "o1", leadId: "l1", status: status as Opportunity["status"], demoAt: "2026-12-23T18:00:00.000Z", setAt: "2026-12-22T15:00:00Z" }],
      ),
    );
  const call = { id: "g1", closer: "Sam Lee", leadName: "Dana", startISO: "2026-12-23T18:00:00.000Z", endISO: "2026-12-23T18:45:00.000Z" };
  const added = (status: string, c: typeof call & { leadId?: string }) => withGoogleCalls(sets(status), [c]).length - 1;
  assert.equal(added("Demo Booked", call), 0);
  assert.equal(added("Cancelled", call), 1);
  assert.equal(added("Demo Booked", { ...call, closer: "Raff Talbot" }), 1);
  assert.equal(added("Demo Booked", { ...call, leadId: "l2" }), 1);
  assert.equal(added("Demo Booked", { ...call, startISO: "2026-12-23T19:00:00.000Z" }), 1);
});

test("the legend's labels narrow the calendar, and only the week shown is kept", () => {
  const events = buildCalendarEvents(
    state(
      [
        { id: "l1", name: "Dana Ortiz", setter: "", closer: "Sam Lee" },
        { id: "l2", name: "Alex Fox", setter: "Raff Talbot", closer: "Sam Lee" },
      ],
      [
        // Monday 00:30 ET: the week's first half hour
        { id: "direct", leadId: "l1", status: "Demo Booked", demoAt: "2026-12-21T05:30:00.000Z", setAt: "2026-12-20T15:00:00Z", bookedVia: "calendly", confirmed: false },
        { id: "triaged", leadId: "l2", status: "Demo Booked", demoAt: "2026-12-23T16:00:00.000Z", setAt: "2026-12-20T15:00:00Z", bookedVia: "setter", confirmed: true },
        { id: "off", leadId: "l1", status: "Cancelled", demoAt: "2026-12-24T16:00:00.000Z", setAt: "2026-12-20T15:00:00Z" },
        // Sunday 23:30 ET, before it, and Monday 00:00 ET, after it
        { id: "before", leadId: "l1", status: "Demo Booked", demoAt: "2026-12-21T04:30:00.000Z", setAt: "2026-12-20T15:00:00Z" },
        { id: "after", leadId: "l1", status: "Demo Booked", demoAt: "2026-12-28T05:00:00.000Z", setAt: "2026-12-20T15:00:00Z" },
      ],
    ),
  );
  const week = eventsInWeek(events, { y: 2026, m: 12, d: 21 });
  const ids = (filter: Parameters<typeof matchesFilter>[1]) => week.filter((e) => matchesFilter(e, filter)).map((e) => e.oppId);
  assert.deepEqual(ids({ edge: null, fill: null }), ["direct", "triaged", "off"]);
  assert.deepEqual(ids({ edge: "edge-unconfirmed", fill: null }), ["direct"]);
  assert.deepEqual(ids({ edge: "edge-confirmed", fill: null }), ["triaged"]);
  assert.deepEqual(ids({ edge: "unclaimed", fill: null }), ["direct"]);
  assert.deepEqual(ids({ edge: null, fill: "booking-direct" }), ["direct"]);
  assert.deepEqual(ids({ edge: "edge-confirmed", fill: "booking-direct" }), []);
});

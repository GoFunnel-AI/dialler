import { test } from "node:test";
import assert from "node:assert/strict";
import { ALL_SETTERS, buildDashboard, rangeBounds, setsPerHour, targetDays, tickerCounts } from "./metrics";
import { emptyEntities } from "./crmRecords";
import type { Activity, CrmState, Lead, Opportunity } from "../types";

// Tuesday 22 Dec 2026, 5 pm US Eastern (UTC-5 in December).
const NOW = new Date("2026-12-22T22:00:00Z");
const et = (day: number, hour: number, minute = 0) =>
  new Date(Date.UTC(2026, 11, day, hour + 5, minute)).toISOString();

const state = (leads: Partial<Lead>[], opportunities: Partial<Opportunity>[] = [], activities: Partial<Activity>[] = []) =>
  ({ ...emptyEntities(), leads, opportunities, activities }) as unknown as CrmState;

test("this week starts on Monday (like the dialer and the calendar)", () => {
  assert.equal(rangeBounds("wtd", NOW).start.toISOString(), et(21, 0));
  assert.equal(rangeBounds("wtd", new Date(et(27, 12))).start.toISOString(), et(21, 0)); // a Sunday
  assert.equal(rangeBounds("wtd", new Date(et(21, 9))).start.toISOString(), et(21, 0)); // the Monday itself
  assert.equal(rangeBounds("today", NOW).start.toISOString(), et(22, 0));
  assert.equal(rangeBounds("mtd", NOW).start.toISOString(), et(1, 0));
});

test("target days: weekdays so far in the range, plus today on a weekend", () => {
  assert.equal(targetDays("today", NOW), 1);
  assert.equal(targetDays("wtd", NOW), 2); // Mon, Tue
  assert.equal(targetDays("mtd", NOW), 16); // 1 Dec is a Tuesday
  assert.equal(targetDays("wtd", new Date(et(27, 12))), 6); // Mon–Fri + Sunday itself
  assert.equal(targetDays("today", new Date(et(26, 12))), 1); // a Saturday
});

test("no saved records: the team's setters with nothing, no rates, empty heatmaps", () => {
  const dash = buildDashboard(state([]), "today", ["Dana Ortiz"], NOW);
  assert.deepEqual(dash.people, [{ name: "Dana Ortiz", sets: 0, shows: 0, demosDue: 0, showRatePct: null, speedMin: null }]);
  assert.equal(dash.team.sets, 0);
  const all = dash.heatmaps[ALL_SETTERS]!;
  assert.equal(all.bookings.flat().reduce((a, b) => a + b, 0), 0);
  assert.ok(all.showRate.flat().every((v) => v === null));
  assert.deepEqual(Object.keys(dash.heatmaps), [ALL_SETTERS, "Dana Ortiz"]);
});

test("sets, show rate, speed to lead and heatmaps come from the saved records", () => {
  const s = state(
    [
      { id: "l1", name: "Dana Ortiz", setter: "Raff Talbot", createdAt: et(22, 10, 5), leadMagnet: true },
      { id: "l2", name: "Sam Reyes", setter: "", createdAt: et(14, 9) },
    ],
    [
      { id: "o1", leadId: "l1", status: "Demo Booked", setAt: et(22, 10, 30), demoAt: et(23, 14) },
      { id: "o2", leadId: "l1", status: "No Show", setAt: et(15, 11), demoAt: et(22, 15) },
      { id: "o3", leadId: "l1", status: "Demo Completed", setAt: et(15, 11), demoAt: et(22, 16) },
      { id: "o4", leadId: "l2", status: "Demo Booked", setAt: et(22, 7, 30), demoAt: et(24, 10) },
    ],
    [
      { id: "a1", leadId: "l1", kind: "call", direction: "outbound", at: et(22, 10, 12), user: "Raff Talbot" },
      { id: "a2", leadId: "l1", kind: "call", direction: "outbound", at: et(22, 11), user: "Raff Talbot" },
    ],
  );
  const dash = buildDashboard(s, "today", ["Dana Ortiz"], NOW);
  assert.deepEqual(
    dash.people.map((p) => [p.name, p.sets, p.shows, p.demosDue, p.showRatePct, p.speedMin]),
    [
      ["Dana Ortiz", 0, 0, 0, null, null],
      ["Raff Talbot", 1, 1, 2, 50, 7],
    ],
  );
  assert.equal(dash.team.sets, 2); // o1, plus o4 on a lead with no setter
  const tue = 2;
  const all = dash.heatmaps[ALL_SETTERS]!;
  assert.equal(all.bookings[tue]![10 - 8], 1);
  assert.equal(all.outside.bookings, 1); // o4 was booked at 7:30 am
  assert.equal(all.optIns[tue]![10 - 8], 1);
  assert.equal(all.showRate[tue]![15 - 8], 0);
  assert.equal(all.showRate[tue]![16 - 8], 100);
  assert.equal(all.showRate[tue]![9 - 8], null);
  assert.equal(dash.heatmaps["Raff Talbot"]!.outside.bookings, 0);
});

test("top bar: this week's sets start on Monday; today's sets by the lead's setter", () => {
  const s = state(
    [{ id: "l1", name: "Dana Ortiz", setter: "Raff Talbot", createdAt: et(18, 9) }],
    [
      { id: "o1", leadId: "l1", status: "Demo Booked", setAt: et(20, 12), demoAt: et(23, 14) }, // Sunday
      { id: "o2", leadId: "l1", status: "Won", value: 5000, setAt: et(22, 9), demoAt: et(22, 13) },
    ],
  );
  const t = tickerCounts(s, NOW);
  assert.equal(t.setsWtd, 1);
  assert.equal(t.setsMtd, 2);
  assert.equal(t.setsToday, 1);
  assert.deepEqual(t.setsTodayBySetter, { "Raff Talbot": 1 });
  assert.equal(t.cashWtd, 5000);
});

test("sets per hour needs 15 minutes of logged-in time; nothing recorded is not zero", () => {
  assert.deepEqual(setsPerHour(1, 4), { value: null, why: "Under 15 min logged in: too little time for an hourly rate" });
  assert.equal(setsPerHour(1, 0).value, null);
  assert.equal(setsPerHour(1, null).why, "Nothing recorded");
  assert.deepEqual(setsPerHour(3, 2 * 3600), { value: 1.5, why: null });
  assert.deepEqual(setsPerHour(0, 15 * 60), { value: 0, why: null });
});

test("top bar: phone and DM setter sets both count as outbound, direct ones do not", () => {
  const vias = ["phoneSetter", "dmSetter", "outbound", "direct", "calendly"] as const;
  const t = tickerCounts(
    state(
      [{ id: "l1", name: "Dana Ortiz", setter: "Raff Talbot", createdAt: et(18, 9) }],
      vias.map((bookedVia) => ({ id: bookedVia, leadId: "l1", status: "Demo Booked", setAt: et(22, 9), demoAt: et(23, 14), bookedVia })),
    ),
    NOW,
  );
  assert.equal(t.setsToday, 5);
  assert.equal(t.outboundSetsToday, 3);
});

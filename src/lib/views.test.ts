import { test } from "node:test";
import assert from "node:assert/strict";
import { GROUPS, PARKED_VIEWS, SMART_VIEWS, findView, getList, inboxLeads, leadIsUnconfirmedSet, leadsInView } from "./views";
import { timeOfBookingFor } from "./listFormat";
import { confirmationPatch } from "./sets";
import type { CrmState, Lead, Opportunity } from "../types";

// Thu 24 Dec 2026, 10:00 AM ET.
const NOW = new Date("2026-12-24T15:00:00Z");
const ME = "Jordan Price";

const AT = {
  yesterday: "2026-12-23T16:00:00.000Z", // Wed 11:00 AM ET
  earlierToday: "2026-12-24T13:00:00.000Z", // Thu 8:00 AM ET (already past)
  laterToday: "2026-12-24T20:00:00.000Z", // Thu 3:00 PM ET
  tonightET: "2026-12-25T03:00:00.000Z", // Thu 10:00 PM ET (already the 25th in UTC)
  tomorrow: "2026-12-25T16:00:00.000Z", // Fri 11:00 AM ET
  nextWeek: "2026-12-30T17:00:00.000Z",
};

const lead = (id: string, name: string, extra: Partial<Lead> = {}): Lead =>
  ({ id, name, status: "Qualified", createdAt: "2026-12-01T15:00:00Z", setter: ME, owner: ME, ...extra }) as unknown as Lead;

const opp = (id: string, leadId: string, extra: Partial<Opportunity>): Opportunity =>
  ({
    id,
    leadId,
    status: "Demo Booked",
    setAt: "2026-12-20T15:00:00.000Z",
    demoAt: AT.tomorrow,
    confirmed: true,
    confirmationStatus: "Confirmed",
    ...extra,
  }) as unknown as Opportunity;

const state = (leads: Lead[], opportunities: Opportunity[]) =>
  ({ leads, opportunities, activities: [], contacts: [], tasks: [] }) as unknown as CrmState;

const names = (key: string, s: CrmState, me = ME) => leadsInView(findView(key)!, s, NOW, me).map((l) => l.name).sort();

/** What a Calendly self-booking looks like when it lands (server/calendlyPlan.ts). */
const calendlyBooking = (id: string, leadId: string, demoAt: string) =>
  opp(id, leadId, { demoAt, bookedVia: "calendly", confirmed: false, confirmationStatus: "Unconfirmed" });

test("Today's Sets: the call is today (ET), whenever the set was made; only my sets", () => {
  const s = state(
    [
      lead("a", "Dana Ortiz"),
      lead("b", "Marcus Bell"),
      lead("c", "Priya Shah"),
      lead("d", "Sam Reyes"),
      lead("e", "Lena Hart", { setter: "Other Setter", owner: "Other Setter" }),
      lead("f", "Owen Clarke", { setter: "", owner: ME }),
      lead("g", "Rita Gomez"),
    ],
    [
      // Set weeks ago, call today: in.
      opp("o-a", "a", { setAt: "2026-12-01T15:00:00Z", demoAt: AT.laterToday }),
      // Set today, call tomorrow: not today's set.
      opp("o-b", "b", { setAt: "2026-12-24T14:00:00Z", demoAt: AT.tomorrow }),
      // 10 PM ET tonight is still today in ET.
      opp("o-c", "c", { demoAt: AT.tonightET }),
      // Call today but cancelled: out.
      opp("o-d", "d", { demoAt: AT.laterToday, status: "Cancelled" }),
      // Someone else's set: out.
      opp("o-e", "e", { demoAt: AT.laterToday }),
      // Owned by me, no setter: mine.
      opp("o-f", "f", { demoAt: AT.earlierToday }),
      // Yesterday's call: out.
      opp("o-g", "g", { demoAt: AT.yesterday }),
    ],
  );
  assert.deepEqual(names("todays-sets", s), ["Dana Ortiz", "Owen Clarke", "Priya Shah"]);
});

test("My Future Sets: the call is on a day after today (ET); later today is not future", () => {
  const s = state(
    [
      lead("a", "Dana Ortiz"),
      lead("b", "Marcus Bell"),
      lead("c", "Priya Shah"),
      lead("d", "Sam Reyes"),
      lead("e", "Lena Hart", { setter: "Other Setter", owner: "Other Setter" }),
    ],
    [
      opp("o-a", "a", { demoAt: AT.tomorrow }),
      opp("o-b", "b", { demoAt: AT.laterToday }),
      opp("o-c", "c", { demoAt: AT.tonightET }),
      opp("o-d", "d", { demoAt: AT.nextWeek, status: "No Show" }),
      opp("o-e", "e", { demoAt: AT.nextWeek }),
    ],
  );
  assert.deepEqual(names("my-future-sets", s), ["Dana Ortiz"]);
});

test("Unconfirmed: future unconfirmed sets, team-wide; a past one is not shown", () => {
  const s = state(
    [
      lead("a", "Dana Ortiz", { setter: "", owner: "" }), // Calendly self-booking, nobody's
      lead("b", "Marcus Bell"),
      lead("c", "Priya Shah"),
      lead("d", "Sam Reyes"),
      lead("e", "Lena Hart"),
    ],
    [
      calendlyBooking("o-a", "a", AT.tomorrow),
      // Already happened, never confirmed: no longer shown.
      calendlyBooking("o-b", "b", AT.earlierToday),
      // Older set with only the boolean.
      opp("o-c", "c", { demoAt: AT.laterToday, confirmed: false, confirmationStatus: undefined }),
      // Confirmed.
      opp("o-d", "d", { demoAt: AT.tomorrow }),
      // Reschedule Requested counts as not confirmed.
      opp("o-e", "e", { demoAt: AT.nextWeek, confirmationStatus: "Reschedule Requested" }),
    ],
  );
  const expected = ["Dana Ortiz", "Lena Hart", "Priya Shah"];
  assert.deepEqual(names("unconfirmed-sets", s), expected);
  // Everyone sees the same list, not only the setter.
  assert.deepEqual(names("unconfirmed-sets", s, "Someone Else"), expected);
  assert.deepEqual(names("unconfirmed-sets", s, ""), expected);
  // The Inbox's "Needs Confirming" group and the Channel pill agree with the view.
  const inboxUnconfirmed = inboxLeads(s, NOW).filter((l) => leadIsUnconfirmedSet(s, l.id, NOW));
  assert.deepEqual(inboxUnconfirmed.map((l) => l.name).sort(), expected);
  assert.equal(leadIsUnconfirmedSet(s, "b", NOW), false);
});

test("confirming a Calendly booking (calendar Confirm) takes it out of Unconfirmed and Needs Confirming", () => {
  const booking = calendlyBooking("o-a", "a", AT.tomorrow);
  const before = state([lead("a", "Dana Ortiz", { setter: "", owner: "" })], [booking]);
  assert.deepEqual(names("unconfirmed-sets", before), ["Dana Ortiz"]);

  // The old Confirm button saved only `confirmed: true`: the set stayed Unconfirmed.
  const oldWay = state(before.leads, [{ ...booking, confirmed: true }]);
  assert.deepEqual(names("unconfirmed-sets", oldWay), ["Dana Ortiz"]);

  const after = state(before.leads, [{ ...booking, ...confirmationPatch() }]);
  assert.deepEqual(names("unconfirmed-sets", after), []);
  assert.equal(leadIsUnconfirmedSet(after, "a", NOW), false);
});

test("Time of Booking shows the next call still to come, never one already past", () => {
  const opps = [
    opp("o1", "a", { demoAt: AT.earlierToday }),
    opp("o2", "a", { demoAt: AT.nextWeek }),
    opp("o3", "a", { demoAt: AT.tomorrow, status: "Cancelled" }),
    opp("o4", "a", { demoAt: AT.laterToday }),
  ];
  assert.equal(timeOfBookingFor("a", opps, NOW), AT.laterToday);
  assert.equal(timeOfBookingFor("a", [opps[0]], NOW), undefined);
});

test("My Non-Dispositioned and Time Zone Relevant are gone; Shared Nurture and Positive EM/TXT are parked off the sidebar", () => {
  const shown = SMART_VIEWS.map((v) => v.id);
  for (const id of ["my-non-dispositioned", "tz-relevant", "shared-nurture", "positive-em-txt"]) {
    assert.ok(!shown.includes(id), id);
    assert.equal(findView(id), undefined, id);
    // Opening the old URL gives an empty list, not the parked one.
    assert.deepEqual(getList(`view:${id}`, state([lead("a", "Dana Ortiz")], []), NOW, ME).leads, []);
  }
  assert.deepEqual(PARKED_VIEWS.map((v) => v.id).sort(), ["positive-em-txt", "shared-nurture"]);
  for (const id of ["my-non-dispositioned", "tz-relevant"]) assert.ok(!PARKED_VIEWS.some((v) => v.id === id), id);
  // Every sidebar heading still has a list under it (no empty "Text & Email").
  for (const g of GROUPS) assert.ok(SMART_VIEWS.some((v) => v.group === g.id), g.id);
  // Every shown list sits under a heading.
  for (const v of SMART_VIEWS) assert.ok(GROUPS.some((g) => g.id === v.group), v.id);
});

test("Parked Shared Nurture still works when brought back: nurtured 7+ days ago, nobody else holding it", () => {
  const shared = PARKED_VIEWS.find((v) => v.id === "shared-nurture")!;
  const s = state(
    [
      lead("a", "Dana Ortiz", { nurtureTaggedAt: "2026-12-10T15:00:00Z" }),
      lead("b", "Marcus Bell", { nurtureTaggedAt: "2026-12-22T15:00:00Z" }),
      lead("c", "Priya Shah", { nurtureTaggedAt: "2026-12-10T15:00:00Z", nurtureClaimedBy: "Other Setter", nurtureClaimedUntil: "2026-12-25T15:00:00Z" }),
    ],
    [],
  );
  assert.deepEqual(leadsInView(shared, s, NOW, ME).map((l) => l.name), ["Dana Ortiz"]);
});

// Claims (plan §4.2 Claims, §7 PR 7). NOW is Thu 24 Dec 10:00 AM ET.
const OTHER = "Casey Morgan";
const CLAIM_LIVE = "2026-12-26T15:00:00.000Z"; // 48 h from NOW
const CLAIM_ENDED = "2026-12-24T14:00:00.000Z"; // an hour ago
const freshLead = (id: string, name: string, extra: Partial<Lead> = {}) =>
  lead(id, name, { createdAt: "2026-12-24T14:00:00Z", ...extra }); // an hour old: on Speed To Lead

test("Nurture / Callback / WhatsApp shows only my live claims", () => {
  const s = state(
    [
      lead("a", "Dana Ortiz", { nurtureTaggedAt: "2026-12-24T14:00:00Z", nurtureClaimedBy: ME, nurtureClaimedUntil: CLAIM_LIVE }),
      // Someone else's claim, even on a lead I own: not mine.
      lead("b", "Marcus Bell", { nurtureTaggedAt: "2026-12-24T14:00:00Z", nurtureClaimedBy: OTHER, nurtureClaimedUntil: CLAIM_LIVE }),
      // My claim ended: off (the old rule kept it for 7 days as owner/setter).
      lead("c", "Priya Shah", { nurtureTaggedAt: "2026-12-22T13:00:00Z", nurtureClaimedBy: ME, nurtureClaimedUntil: CLAIM_ENDED }),
      // Tagged, owned by me, but no claim.
      lead("d", "Sam Reyes", { nurtureTaggedAt: "2026-12-23T15:00:00Z" }),
    ],
    [],
  );
  assert.deepEqual(names("my-callback-nurture", s), ["Dana Ortiz"]);
  assert.deepEqual(names("my-callback-nurture", s, OTHER), ["Marcus Bell"]);
  // Nobody signed in (the server's list sync): empty.
  assert.deepEqual(names("my-callback-nurture", s, ""), []);
});

test("a claimed lead is off every other list, for everyone, the claimant included", () => {
  const claimed = { nurtureTaggedAt: "2026-12-24T14:00:00Z", nurtureClaimedBy: ME, nurtureClaimedUntil: CLAIM_LIVE };
  const s = state(
    [
      freshLead("a", "Dana Ortiz", claimed),
      freshLead("b", "Marcus Bell"),
      freshLead("c", "Priya Shah", { ...claimed, nurtureClaimedUntil: CLAIM_ENDED }),
    ],
    [],
  );
  for (const who of [ME, OTHER, ""]) {
    assert.deepEqual(names("speed-to-lead-all", s, who), ["Marcus Bell", "Priya Shah"], who || "server");
  }
  for (const view of [...SMART_VIEWS, ...PARKED_VIEWS]) {
    if (["my-callback-nurture", "todays-sets", "my-future-sets", "unconfirmed-sets"].includes(view.id)) continue;
    for (const who of [ME, OTHER, ""]) {
      assert.ok(!leadsInView(view, s, NOW, who).some((l) => l.id === "a"), `${view.id} as ${who || "server"}`);
    }
  }
});

test("a claimed lead stays on the setter views (Today's Sets, My Future Sets, Unconfirmed)", () => {
  const claimed = { nurtureTaggedAt: "2026-12-24T14:00:00Z", nurtureClaimedBy: OTHER, nurtureClaimedUntil: CLAIM_LIVE };
  const s = state(
    [lead("a", "Dana Ortiz", claimed), lead("b", "Marcus Bell", claimed)],
    [
      opp("o-a", "a", { demoAt: AT.laterToday }),
      opp("o-b", "b", { demoAt: AT.tomorrow, confirmed: false, confirmationStatus: "Unconfirmed" }),
    ],
  );
  assert.deepEqual(names("todays-sets", s), ["Dana Ortiz"]);
  assert.deepEqual(names("my-future-sets", s), ["Marcus Bell"]);
  assert.deepEqual(names("unconfirmed-sets", s), ["Marcus Bell"]);
});

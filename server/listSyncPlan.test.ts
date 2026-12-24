/** Run: node --import tsx --test server/listSyncPlan.test.ts */

import { test } from "node:test";
import assert from "node:assert/strict";
import { DIALER_VIEWS, dialerViewId } from "../src/lib/dialerViews.js";
import { findView } from "../src/lib/views.js";
import { diffMembers, heldBack, wantedFor, type SyncRecords } from "./listSyncPlan.js";

/** 3 AM in New York: outside every US lead's calling hours. */
const NOW = new Date("2026-12-22T08:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString();

const lead = (id: string, over: object = {}) => ({ id, name: `Dana ${id}`, status: "Potential", channel: "paid", source: "facebook", createdAt: daysAgo(1), ...over });
const contact = (leadId: string, phone: string, over: object = {}) => ({ id: `${leadId}-c`, leadId, name: "Dana Ortiz", email: "dana@example.com", phone, ...over });
const set = (leadId: string, status: string) => ({ id: `${leadId}-s`, leadId, status, setAt: daysAgo(1), demoAt: daysAgo(1) });
const records = (r: { leads: object[]; contacts: object[]; opportunities?: object[]; activities?: object[] }) =>
  ({ opportunities: [], activities: [], ...r }) as unknown as SyncRecords;
const none = new Set<string>();

test("every sendable list exists, and lists that depend on the viewer or on booked leads aren't sendable", () => {
  for (const id of Object.keys(DIALER_VIEWS)) if (id !== "leads") assert.ok(findView(id), id);
  assert.equal(dialerViewId("leads"), "leads");
  assert.equal(dialerViewId("view:paid-under-7"), "paid-under-7");
  for (const key of ["inbox", "view:todays-sets", "view:rga-signed-clients", "view:unconfirmed-sets", "view:constructor", "single:leads"]) {
    assert.equal(dialerViewId(key), null, key);
  }
});

test("removed and parked lists can't be sent to the dialer", () => {
  for (const id of ["my-non-dispositioned", "tz-relevant", "shared-nurture", "positive-em-txt"]) {
    assert.equal(dialerViewId(`view:${id}`), null, id);
    assert.equal(Object.hasOwn(DIALER_VIEWS, id), false, id);
  }
});

test("no sendable list needs activities: the sync no longer loads them", () => {
  // A lead who only texted back (what Positive EM/TXT went by) is wanted the same with or without activities.
  const base = { leads: [lead("a"), lead("b", { channel: "organic", source: "organic" })], contacts: [contact("a", "2125550101"), contact("b", "2125550102")] };
  const withReplies = records({ ...base, activities: [{ id: "t", leadId: "a", kind: "sms", direction: "inbound", at: daysAgo(1) }] });
  for (const id of Object.keys(DIALER_VIEWS)) {
    assert.deepEqual([...wantedFor(id, withReplies, none, NOW).wanted.keys()], [...wantedFor(id, records(base), none, NOW).wanted.keys()], id);
  }
});

test("a lead on the list goes, with the CRM lead id its calls come back with, even at night", () => {
  const r = records({ leads: [lead("a", { sourceDetail: "Meta Ads" }), lead("old", { createdAt: daysAgo(9) })], contacts: [contact("a", "(212) 555-0101"), contact("old", "2125550102")] });
  const { wanted } = wantedFor("paid-under-7", r, none, NOW);
  assert.deepEqual([...wanted.values()], [
    {
      phone10: "2125550101",
      leadId: "a",
      contact: { phone: "+12125550101", first_name: "Dana", last_name: "Ortiz", email: "dana@example.com", fields: { "CRM lead id": "a", Source: "Meta Ads" } },
    },
  ]);
});

test("who stays off: Do Not Call, booked, won, bad fit, foreign numbers, shared phones", () => {
  const r = records({
    leads: [lead("ok"), lead("dnc", { dnc: true }), lead("dnc-twin"), lead("booked"), lead("won"), lead("bad", { status: "Bad Fit" }), lead("uk"), lead("none"), lead("twin"), lead("noshow"), lead("elsewhere")],
    contacts: [
      contact("ok", "2125550101"), contact("dnc", "2125550102"), contact("dnc-twin", "+1 212 555 0102"), contact("booked", "2125550103"),
      contact("won", "2125550104"), contact("bad", "2125550105"), contact("uk", "+44 20 7946 0958"), contact("twin", "2125550101"),
      contact("noshow", "2125550106"), contact("elsewhere", "2125550107"),
    ],
    opportunities: [set("booked", "Demo Booked"), set("won", "Won"), set("noshow", "No Show")],
  });
  const { wanted, kept } = wantedFor("leads", r, new Set(["2125550107"]), NOW);
  assert.deepEqual([...wanted.values()].map((w) => w.leadId), ["ok", "noshow"]);
  assert.deepEqual(kept, { dnc: 2, bookedOrBadFit: 3, noUsPhone: 2, samePhone: 1, onOtherList: 1 });
});

test("a list that isn't sendable wants nobody", () => {
  const r = records({ leads: [lead("a")], contacts: [contact("a", "2125550101")] });
  assert.equal(wantedFor("todays-sets", r, none, NOW).wanted.size, 0);
  assert.equal(wantedFor("toString", r, none, NOW).wanted.size, 0);
});

test("the difference: new people are added, people who left come off, held-back ones are never resent", () => {
  const r = records({ leads: [lead("a"), lead("b"), lead("c")], contacts: [contact("a", "2125550101"), contact("b", "2125550102"), contact("c", "2125550103")] });
  const { wanted } = wantedFor("leads", r, none, NOW);
  const d = diffMembers(wanted, [
    { phone10: "2125550101", state: "sent" },
    { phone10: "2125550102", state: "held" },
    { phone10: "2125550108", state: "sent" },
    { phone10: "2125550109", state: "held" },
  ]);
  assert.deepEqual(d.add.map((w) => w.phone10), ["2125550103"]);
  assert.deepEqual(d.remove, ["2125550108"]);
  assert.deepEqual(d.forget, ["2125550109"]);
  // Taken off the dialer: everyone comes off.
  assert.deepEqual(diffMembers(new Map(), [{ phone10: "2125550101", state: "sent" }]), { add: [], remove: ["2125550101"], forget: [] });
});

test("the dialer's answer: held-back and rejected people by their place in the batch", () => {
  const held = heldBack({ added: 1, suppressed_contacts: [{ index: 1, reason: "do_not_call" }], rejected: [{ index: 2, reason: "bad phone" }, { index: 9, reason: "x" }, null] }, 3);
  assert.deepEqual([...held], [[1, "do_not_call"], [2, "bad phone"]]);
  assert.equal(heldBack(null, 3).size, 0);
});

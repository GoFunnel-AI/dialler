/** Run: node --import tsx --test server/pushStopsPlan.test.ts */

import { test } from "node:test";
import assert from "node:assert/strict";
import { OPP_STATUSES, LEAD_STATUSES } from "../src/types.js";
import { dialablePhone, planStops, stopReason, type CrmContactRow, type CrmLeadRow, type CrmSetRow, type SentStop } from "./pushStopsPlan.js";

test("the rule: booked, won or a bad fit stops; anything else doesn't", () => {
  const bySet = Object.fromEntries(OPP_STATUSES.map((s) => [s, stopReason("Potential", [s])]));
  assert.deepEqual(bySet, {
    "Demo Booked": "booked: Demo Booked",
    "Demo Completed": "booked: Demo Completed",
    "No Show": null,
    Cancelled: null,
    Rescheduled: "booked: Rescheduled",
    Won: "booked: Won",
    Lost: null,
  });
  const byLead = Object.fromEntries(LEAD_STATUSES.map((s) => [s, stopReason(s, [])]));
  assert.deepEqual(byLead, { Potential: null, Qualified: null, Unqualified: "lead: Unqualified", "Bad Fit": "lead: Bad Fit" });
});

test("the rule names the most advanced set, and a set comes before the lead's status", () => {
  assert.equal(stopReason("Potential", ["Cancelled", "Demo Booked", "Won"]), "booked: Won");
  assert.equal(stopReason("Bad Fit", ["No Show", "Rescheduled"]), "booked: Rescheduled");
  assert.equal(stopReason("Bad Fit", ["No Show", "Cancelled"]), "lead: Bad Fit");
});

test("only a usable US number can be stopped", () => {
  assert.equal(dialablePhone("(212) 555-0130"), "2125550130");
  assert.equal(dialablePhone("+1 212 555 0131"), "2125550131");
  assert.equal(dialablePhone("12125550132"), "2125550132");
  for (const bad of ["", "555-0130", "+44 20 7946 0958", "(012) 555-0130", "(212) 155-0130", "212555013"]) {
    assert.equal(dialablePhone(bad), null, bad);
  }
  assert.equal(dialablePhone(undefined), null);
});

const lead = (id: string, over: Partial<CrmLeadRow> = {}): CrmLeadRow => ({ id, status: "Potential", dnc: false, ...over });
const contact = (leadId: string, phone: string): CrmContactRow => ({ leadId, phone });
const set = (leadId: string, status: string): CrmSetRow => ({ leadId, status });
const sent = (phone10: string, leadId: string, reason = "booked: Demo Booked"): SentStop => ({ phone10, leadId, reason });

const DANA = "smoke-push-stops-dana";
const MARCUS = "smoke-push-stops-marcus";
const base = {
  leads: [lead(DANA), lead(MARCUS)],
  contacts: [contact(DANA, "(212) 555-0130"), contact(MARCUS, "(212) 555-0131")],
  sets: [] as CrmSetRow[],
  sent: [] as SentStop[],
  max: 1000,
};

test("a booked lead is stopped; a lead with no set is left on the list", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "Demo Booked")] });
  assert.deepEqual(plan.stop, [sent("2125550130", DANA)]);
  assert.deepEqual(plan.release, []);
  assert.equal(plan.wanted, 1);
});

test("a second run sends nothing", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "Demo Booked")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan, { stop: [], release: [], wanted: 1, waiting: 0 });
});

test("a set moving on (Demo Booked to Won) sends nothing new", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "Won")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan.stop, []);
  assert.deepEqual(plan.release, []);
});

test("cancelled and Potential again: the CRM's stop is released", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "Cancelled")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan.stop, []);
  assert.deepEqual(plan.release, ["2125550130"]);
});

test("a No Show releases too (release does not put them back on a list)", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "No Show")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan.release, ["2125550130"]);
});

test("a Bad Fit or Unqualified lead is stopped with the lead's status as the reason", () => {
  const plan = planStops({ ...base, leads: [lead(DANA), lead(MARCUS, { status: "Bad Fit" })] });
  assert.deepEqual(plan.stop, [sent("2125550131", MARCUS, "lead: Bad Fit")]);
  const unq = planStops({ ...base, leads: [lead(DANA, { status: "Unqualified" }), lead(MARCUS)] });
  assert.deepEqual(unq.stop, [sent("2125550130", DANA, "lead: Unqualified")]);
});

test("Do Not Call leads are skipped both ways", () => {
  const booked = planStops({ ...base, leads: [lead(DANA, { dnc: true }), lead(MARCUS)], sets: [set(DANA, "Won")] });
  assert.deepEqual(booked.stop, []);
  const wasStopped = planStops({ ...base, leads: [lead(DANA, { dnc: true }), lead(MARCUS)], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(wasStopped.release, [], "a DNC lead's stop is left alone");
});

test("a lead with no usable phone is skipped", () => {
  const plan = planStops({
    ...base,
    contacts: [contact(DANA, ""), contact(MARCUS, "+44 20 7946 0958")],
    sets: [set(DANA, "Demo Booked"), set(MARCUS, "Won")],
  });
  assert.deepEqual(plan, { stop: [], release: [], wanted: 0, waiting: 0 });
});

test("every phone a booked lead has is stopped", () => {
  const plan = planStops({ ...base, contacts: [...base.contacts, contact(DANA, "212-555-0132")], sets: [set(DANA, "Demo Booked")] });
  assert.deepEqual(plan.stop.map((s) => s.phone10), ["2125550130", "2125550132"]);
});

test("a phone two leads share is stopped if either needs it, and kept stopped until neither does", () => {
  const shared = { ...base, contacts: [contact(DANA, "(212) 555-0130"), contact(MARCUS, "212.555.0130")] };
  assert.deepEqual(planStops({ ...shared, sets: [set(MARCUS, "Demo Booked")] }).stop, [sent("2125550130", MARCUS)]);
  const oneLeft = planStops({ ...shared, leads: [lead(DANA, { status: "Bad Fit" }), lead(MARCUS)], sent: [sent("2125550130", MARCUS)] });
  assert.deepEqual(oneLeft.release, []);
  assert.deepEqual(planStops({ ...shared, sent: [sent("2125550130", MARCUS)] }).release, ["2125550130"]);
});

test("a deleted lead's stop is released; nothing the CRM didn't send is ever released", () => {
  const plan = planStops({ ...base, leads: [lead(MARCUS)], contacts: [contact(MARCUS, "(212) 555-0131")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan.release, ["2125550130"]);
  assert.deepEqual(planStops(base).release, []);
});

test("a contact whose lead is gone stops nothing", () => {
  const plan = planStops({ ...base, leads: [], sets: [set(DANA, "Won")] });
  assert.deepEqual(plan.stop, []);
});

test("over the per-run cap, the rest wait for the next run", () => {
  const leads = Array.from({ length: 5 }, (_, i) => lead(`L${i}`, { status: "Bad Fit" }));
  const contacts = leads.map((l, i) => contact(l.id, `(212) 555-013${i}`));
  const old = [sent("2125550140", "gone-1"), sent("2125550141", "gone-2"), sent("2125550142", "gone-3")];
  const plan = planStops({ leads, contacts, sets: [], sent: old, max: 2 });
  assert.equal(plan.stop.length, 2);
  assert.equal(plan.release.length, 2);
  assert.equal(plan.waiting, 3 + 1);
  assert.equal(plan.wanted, 5);
});

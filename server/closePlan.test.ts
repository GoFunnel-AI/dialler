import assert from "node:assert/strict";
import { test } from "node:test";
import type { Contact, Lead, Opportunity } from "../src/types.js";
import { closeCopyOf, contactChanges, leadChanges, leftOut, newLead, sameLead, setChanges, snapshotOf, type CloseLead } from "./closePlan.js";

const users = new Map([["user_1", "Harry Mundi"]]);
const NOW = new Date("2026-12-23T19:00:00Z");
const close = (over: Partial<CloseLead> = {}): CloseLead => ({
  id: "lead_dana", name: "Dana Ortiz", display_name: "Dana Ortiz", description: "", status_label: "Potential",
  date_created: "2026-12-23T18:55:00.000000+00:00", date_updated: "2026-12-23T18:56:00.000000+00:00",
  contacts: [{ id: "cont_1", name: "Dana Ortiz", title: null, emails: [{ email: "Dana@OrtizRoofing.com" }], phones: [{ phone: "+12125550142" }] }],
  opportunities: [], custom: {}, ...over,
});
const deal = (over: object) => ({ id: "oppo_1", status_label: "Demo Booked", status_type: "active", value: 0, date_won: null, date_updated: "2026-12-22T20:00:00Z", user_name: null, ...over });
const booked = { id: "s1", leadId: "l1", contactId: "c1", status: "Demo Booked", confidence: 50, value: 0, note: "", setAt: "2026-12-20T18:00:00Z", demoAt: "2026-12-22T18:00:00Z" } as Opportunity;

test("a new Close lead comes in with its contact", () => {
  const l = close({ custom: { Source: "IG Organic | Lead Magnet", "Assigned Closer": "user_1" } });
  const { lead, contacts } = newLead(l, snapshotOf(l, users));
  assert.equal(lead.id, "close-lead_dana");
  assert.deepEqual([lead.source, lead.channel, lead.funnelType, lead.closer], ["instagram", "organic", "resource", "Harry Mundi"]);
  assert.deepEqual([contacts[0]!.email, contacts[0]!.phone], ["dana@ortizroofing.com", "(212) 555-0142"]);
});

test("test leads, staff and leads nobody can reach stay out; Do Not Call always comes in", () => {
  assert.equal(leftOut(close()), null);
  assert.equal(leftOut(close({ contacts: [] })), "no email or phone");
  assert.equal(leftOut(close({ display_name: "Test Lead" })), "test");
  assert.equal(leftOut(close({ display_name: "Test Lead", status_label: "DNC" })), null);
});

test("only what changed in Close is written, and a CRM edit stays", () => {
  const before = snapshotOf(close(), users);
  const now = snapshotOf(close({ status_label: "Call Booked" }), users);
  const lead = { name: "Dana O. (edited)", status: "Potential" } as Lead;
  // Close's raw copy is checked in its own test below.
  const fields = (changes: Partial<Lead>) => Object.fromEntries(Object.entries(changes).filter(([k]) => k !== "close"));
  assert.deepEqual(fields(leadChanges(lead, now, before, null)), { status: "Qualified" });
  assert.deepEqual(fields(leadChanges(lead, before, before, null)), {});
  // First read: the name was edited in the CRM since the import, the status wasn't.
  assert.deepEqual(fields(leadChanges(lead, now, null, { name: "Dana", status: "Potential" } as Lead)), { status: "Qualified" });
});

test("Do Not Call is added, never taken off", () => {
  const dnc = snapshotOf(close({ status_label: "DNC" }), users);
  const open = snapshotOf(close(), users);
  assert.equal(leadChanges({} as Lead, dnc, open, null).dnc, true);
  assert.equal("dnc" in leadChanges({ dnc: true } as Lead, open, dnc, null), false);
});

test("a new phone in Close fills the gap, and is not added twice", () => {
  const have = [{ id: "c1", leadId: "l1", name: "Dana Ortiz", email: "dana@ortizroofing.com", phone: "", title: "" }] as Contact[];
  assert.deepEqual(contactChanges(close(), "l1", have, null), { added: [], filled: [{ id: "c1", changes: { phone: "(212) 555-0142" } }] });
  assert.deepEqual(contactChanges(close(), "l1", [{ ...have[0]!, phone: "212-555-0142" }], null), { added: [], filled: [] });
});

test("the same person is one lead: by email, or by phone and a shared name", () => {
  const s = snapshotOf(close(), users);
  const c = (over: Partial<Contact>) => [{ id: "c", leadId: "l9", name: "", email: "", phone: "", title: "", ...over }];
  assert.equal(sameLead(close(), s, c({ email: "dana@ortizroofing.com" })), "l9");
  assert.equal(sameLead(close(), s, c({ phone: "(212) 555-0142", name: "Ortiz Roofing" })), "l9");
  assert.equal(sameLead(close(), s, c({ phone: "(212) 555-0142", name: "Sam Lee" })), null);
});

test("a deal's result lands on the booked call, once", () => {
  const noShow = close({ opportunities: [deal({ status_label: "Demo Not Completed" })] });
  assert.deepEqual(setChanges(noShow, "l1", [booked], null, NOW).changed, [{ id: "s1", changes: { status: "No Show" } }]);
  assert.deepEqual(setChanges(noShow, "l1", [{ ...booked, status: "Demo Completed" }], null, NOW).changed, []);
  const won = close({ opportunities: [deal({ status_label: "Closed (Signed Client)", status_type: "won", value: 650000, date_won: "2026-12-22" })] });
  assert.deepEqual(setChanges(won, "l1", [booked], null, NOW).changed, [{ id: "s1", changes: { status: "Won", confidence: 100, value: 6500 } }]);
  assert.equal(setChanges(won, "l1", [], null, NOW).added.length, 1);
  assert.deepEqual(setChanges(won, "l1", [{ ...booked, status: "Won" }], null, NOW), { added: [], changed: [] });
});

const webinar = {
  Source: "IG Organic | Lead Magnet", "Campaign Name": "ORGANIC // All Stages", "Funnels Entered": ["lead-magnet:Agency Pricing Playbook", "webinar:Evergreen"],
  "Current Funnel": "Evergreen Webinar", Tags: "free course lead", "Webinar Evergreen Pipeline (Amplivert)": "Registered",
  "Webinar Date (Amplivert)": "2026-12-28", "Current Webinar": "Agency Systems Masterclass",
};

test("Close's raw values are kept: every field the engine reads, the 12-way status and each deal's stage", () => {
  const l = close({ status_label: "Call Booked", custom: webinar, opportunities: [deal({ pipeline_name: "Sales" })] });
  assert.deepEqual(closeCopyOf(l), {
    id: "lead_dana", source: "IG Organic | Lead Magnet", campaignName: "ORGANIC // All Stages", skCampaignName: "",
    funnelsEntered: ["lead-magnet:Agency Pricing Playbook", "webinar:Evergreen"], currentFunnel: "Evergreen Webinar", tags: "free course lead",
    webinarPipeline: "Registered", webinarDate: "2026-12-28", currentWebinar: "Agency Systems Masterclass", status: "Call Booked",
    deals: [{ id: "oppo_1", status: "Demo Booked", type: "active", pipeline: "Sales", updatedAt: "2026-12-22T20:00:00Z" }],
  });
  assert.deepEqual(snapshotOf(l, users).close, closeCopyOf(l));
  assert.deepEqual(newLead(l, snapshotOf(l, users)).lead.close, closeCopyOf(l));
});

test("the copy refreshes on every read, and nothing edited in the CRM is overwritten", () => {
  const first = close({ custom: webinar });
  const later = close({ status_label: "Cancelled", custom: { ...webinar, "Webinar Evergreen Pipeline (Amplivert)": "VIP Registered", Tags: "" } });
  const before = snapshotOf(first, users);
  const now = snapshotOf(later, users);
  // The team renamed the lead and retyped the campaign in the CRM.
  const lead = { name: "Dana O. (edited)", status: "Potential", campaignName: "Retyped in the CRM", close: before.close } as Lead;
  const changes = leadChanges(lead, now, before, null);
  assert.deepEqual(Object.keys(changes).sort(), ["close", "status"]);
  assert.equal(changes.close!.webinarPipeline, "VIP Registered");
  assert.equal(changes.close!.status, "Cancelled");
  // An emptied field in Close is emptied in the copy: it is Close's value, not the CRM's.
  assert.equal(changes.close!.tags, "");
  // Same values in another key order (as the database returns them): nothing to write.
  const reordered = Object.fromEntries(Object.entries(now.close!).reverse()) as unknown as Lead["close"];
  assert.deepEqual(leadChanges({ ...lead, status: "Qualified", close: reordered }, now, before, null), {});
  // A copy a CRM tab saved over with an old one comes back on the next read, even if Close didn't change.
  assert.deepEqual(Object.keys(leadChanges({ ...lead, status: "Qualified", close: before.close }, now, now, null)), ["close"]);
  // A lead read before this copy existed gets it on its next read; its old snapshot has none.
  const old = { ...before, close: undefined };
  assert.deepEqual(Object.keys(leadChanges({ ...lead, close: undefined }, before, old, null)), ["close"]);
});

test("a deal moved to Demo Cancelled marks the booked call Cancelled", () => {
  const cancelled = close({ opportunities: [deal({ status_label: "Demo Cancelled" })] });
  assert.deepEqual(setChanges(cancelled, "l1", [booked], null, NOW).changed, [{ id: "s1", changes: { status: "Cancelled" } }]);
  // Already Cancelled at the last read: not written again.
  const before = snapshotOf(cancelled, users);
  assert.deepEqual(setChanges(cancelled, "l1", [booked], before, NOW).changed, []);
});

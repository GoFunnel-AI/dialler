import { test } from "node:test";
import assert from "node:assert/strict";
import { inboxLeads, reachedOutLeadIds, unreadCount } from "./views";
import { latestInboundChannel } from "./listFormat";
import type { Activity, CrmState, Lead } from "../types";

const NOW = new Date("2026-12-22T18:00:00Z");
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3600_000).toISOString();

const lead = (id: string, name: string, status: Lead["status"] = "Potential") =>
  ({ id, name, status, createdAt: hoursAgo(200) }) as unknown as Lead;
const act = (id: string, leadId: string, a: Partial<Activity>): Activity =>
  ({ id, leadId, contactId: "", user: "", at: hoursAgo(1), kind: "call", direction: "outbound", ...a }) as Activity;

const state = (leads: Lead[], activities: Activity[]) =>
  ({ leads, activities, opportunities: [] }) as unknown as CrmState;

test("a lead who texted or called in the last 48 hours is in the Inbox, whatever their status", () => {
  const leads = [
    lead("l-dana", "Dana Ortiz", "Unqualified"),
    lead("l-marcus", "Marcus Bell", "Unqualified"),
    lead("l-priya", "Priya Shah", "Unqualified"),
    lead("l-sam", "Sam Reyes", "Unqualified"),
  ];
  const s = state(leads, [
    act("a1", "l-dana", { kind: "sms", direction: "inbound", body: "Still interested" }),
    act("a2", "l-marcus", { direction: "inbound", outcome: "attempted", dialer: { missed: true } }),
    act("a3", "l-priya", { kind: "sms", direction: "inbound", at: hoursAgo(60) }), // too long ago
    act("a4", "l-sam", { direction: "outbound", outcome: "attempted" }), // we called them
  ]);
  assert.deepEqual([...reachedOutLeadIds(s.activities, NOW)].sort(), ["l-dana", "l-marcus"]);
  assert.deepEqual(inboxLeads(s, NOW).map((l) => l.name), ["Dana Ortiz", "Marcus Bell"]);
});

test("the 31-row cap never pushes out someone who reached out", () => {
  const busy = Array.from({ length: 40 }, (_, i) => lead(`l-${i}`, `Lead ${i}`));
  const caller = lead("l-caller", "Dana Ortiz", "Unqualified");
  const s = state([...busy, caller], [
    // Every busy lead has something newer than Dana's missed call.
    ...busy.map((l, i) => act(`b${i}`, l.id, { kind: "note", at: hoursAgo(1) })),
    act("m1", "l-caller", { direction: "inbound", outcome: "voicemail", at: hoursAgo(30), dialer: { missed: true, voicemailLeft: true } }),
  ]);
  const inbox = inboxLeads(s, NOW);
  assert.equal(inbox.length, 32);
  assert.equal(inbox.at(-1)!.name, "Dana Ortiz");
});

test("a missed call counts as unread; a call we picked up doesn't", () => {
  const leads = [lead("l-dana", "Dana Ortiz"), lead("l-marcus", "Marcus Bell"), lead("l-priya", "Priya Shah")];
  const s = state(leads, [
    act("a1", "l-dana", { direction: "inbound", outcome: "attempted" }),
    act("a2", "l-marcus", { direction: "inbound", outcome: "answered" }),
    act("a3", "l-priya", { kind: "sms", direction: "inbound" }),
  ]);
  assert.equal(unreadCount(s, NOW), 2);
});

test("the Channel column names the latest way they reached us", () => {
  // Like the app: a new activity makes a new list, never a change to the old one.
  let s = state([lead("l-dana", "Dana Ortiz")], [
    act("a1", "l-dana", { kind: "sms", direction: "inbound", at: hoursAgo(5) }),
    act("a2", "l-dana", { direction: "inbound", outcome: "attempted", at: hoursAgo(2) }),
  ]);
  const add = (a: Activity) => (s = { ...s, activities: [...s.activities, a] });
  assert.equal(latestInboundChannel("l-dana", s), "missed");
  add(act("a3", "l-dana", { direction: "inbound", outcome: "answered", at: hoursAgo(1) }));
  assert.equal(latestInboundChannel("l-dana", s), "call");
  add(act("a4", "l-dana", { kind: "sms", direction: "inbound", at: hoursAgo(0.5) }));
  assert.equal(latestInboundChannel("l-dana", s), "sms");
  assert.equal(latestInboundChannel("l-nobody", s), null);
});

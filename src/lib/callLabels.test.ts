import { test } from "node:test";
import assert from "node:assert/strict";
import { dialerOutcomeLabel, isDialerText, isMissedInbound, isOurAttempt, textDelivery } from "./callLabels";
import type { Activity } from "../types";

const call = (over: Partial<Activity>): Activity => ({
  id: "gf-call-c1",
  leadId: "lead-dana",
  contactId: "contact-dana",
  kind: "call",
  at: "2026-12-22T14:04:00.000Z",
  user: "Raff Talbot",
  direction: "outbound",
  outcome: "attempted",
  ...over,
});

test("a missed call from the lead is not one of our attempts", () => {
  const missed = call({ direction: "inbound", outcome: "attempted", user: "", dialer: { callId: "c1", missed: true } });
  const missedVoicemail = call({ direction: "inbound", outcome: "voicemail", user: "", dialer: { callId: "c1", missed: true, voicemailLeft: true } });
  assert.deepEqual([isMissedInbound(missed), isOurAttempt(missed)], [true, false]);
  assert.deepEqual([isMissedInbound(missedVoicemail), isOurAttempt(missedVoicemail)], [true, false]);
  // Picked up inbound: neither.
  const picked = call({ direction: "inbound", outcome: "answered" });
  assert.deepEqual([isMissedInbound(picked), isOurAttempt(picked)], [false, false]);
  // Our no pickup / voicemail: an attempt.
  assert.deepEqual([isMissedInbound(call({})), isOurAttempt(call({})), isOurAttempt(call({ outcome: "voicemail" }))], [false, true, true]);
  assert.equal(isOurAttempt(call({ outcome: "answered" })), false);
  assert.equal(isMissedInbound(call({ kind: "sms", direction: "inbound" })), false);
});

test("the dialer's outcome shows unless the rep never filed one", () => {
  assert.equal(dialerOutcomeLabel(call({ dialer: { statusCode: "GFCBK", outcomeLabel: "Callback" } })), "Callback");
  assert.equal(dialerOutcomeLabel(call({ dialer: { statusCode: "GFSKIP", outcomeLabel: "Missing disposition" } })), null);
  assert.equal(dialerOutcomeLabel(call({ dialer: { statusCode: "dispo", outcomeLabel: "Disposition" } })), null);
  assert.equal(dialerOutcomeLabel(call({ dialer: { callId: "c1" } })), null);
  assert.equal(dialerOutcomeLabel(call({})), null);
});

test("dialer texts show delivery, not a made-up Opened", () => {
  const sms = (over: Partial<Activity>) => call({ kind: "sms", id: "act-1", body: "Hi Dana", ...over });
  assert.equal(isDialerText(sms({})), false);
  assert.equal(isDialerText(sms({ id: "gf-text-t1" })), true);
  assert.equal(isDialerText(sms({ dialer: { textId: "t1" } })), true);
  assert.equal(textDelivery(sms({ id: "gf-text-t1" })), "Sent");
  assert.equal(textDelivery(sms({ dialer: { textId: "t1", delivery: "delivered" } })), "Delivered");
  assert.equal(textDelivery(sms({ dialer: { textId: "t1", delivery: "failed" } })), "Failed");
});

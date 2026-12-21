import { test } from "node:test";
import assert from "node:assert/strict";
import { dialerCallToMerge, setterLogOnto } from "./dialerCallLog";
import type { Activity } from "../types";

const NOW = Date.parse("2026-12-22T14:10:00Z");

/** The dialer's record of a call to Dana Ortiz, as its webhook saves it. */
const fromDialer = (over: Partial<Activity> = {}): Activity => ({
  id: "gf-call-c1",
  leadId: "lead-dana",
  contactId: "contact-dana",
  kind: "call",
  at: "2026-12-22T14:04:00.000Z",
  user: "Raff Talbot",
  direction: "outbound",
  outcome: "answered",
  durationSec: 95,
  mode: "triage",
  dialer: { callId: "c1", statusCode: "GFCBK", outcomeLabel: "Callback", eventAt: "2026-12-22T14:06:00.000Z" },
  ...over,
});

const started = Date.parse("2026-12-22T14:04:30Z");

test("the dialer's record of this call is found", () => {
  assert.equal(dialerCallToMerge([fromDialer()], "lead-dana", started, NOW)?.id, "gf-call-c1");
  // The dialer's start is cut to the minute: a record a little before the frame's start still matches.
  assert.equal(dialerCallToMerge([fromDialer({ at: "2026-12-22T14:03:00.000Z" })], "lead-dana", started, NOW)?.id, "gf-call-c1");
});

test("other calls are not this call", () => {
  const none = (a: Activity, start: number | null = started) => assert.equal(dialerCallToMerge([a], "lead-dana", start, NOW), null);
  none(fromDialer({ leadId: "lead-marcus" }));
  none(fromDialer({ direction: "inbound" }));
  none(fromDialer({ kind: "sms" }));
  none(fromDialer({ at: "2026-12-22T13:50:00.000Z" })); // an earlier call
  none(fromDialer({ dialer: undefined })); // not from the dialer
  none(fromDialer({ dialer: { callId: "c1", fromCrm: true } })); // already has a setter's log
  // No start time known: the last ten minutes.
  assert.equal(dialerCallToMerge([fromDialer()], "lead-dana", null, NOW)?.id, "gf-call-c1");
  none(fromDialer({ at: "2026-12-22T13:57:00.000Z" }), null);
});

test("the newest of two dialer records is the one", () => {
  const older = fromDialer({ id: "gf-call-c0", at: "2026-12-22T14:03:00.000Z", dialer: { callId: "c0" } });
  assert.equal(dialerCallToMerge([older, fromDialer()], "lead-dana", started, NOW)?.id, "gf-call-c1");
});

test("the setter's outcome and name go on the dialer's record; the dialer's facts stay", () => {
  const merged = setterLogOnto(
    fromDialer({ user: "eyad shawky" }),
    { user: "Dana Setter", outcome: "attempted", durationSec: 0, mode: "triage", fromMole: false, voicemailDrop: true },
    "req-1",
  );
  assert.deepEqual(merged, {
    ...fromDialer(),
    user: "Dana Setter",
    outcome: "attempted",
    durationSec: 95,
    fromMole: false,
    voicemailDrop: true,
    dialer: { ...fromDialer().dialer, fromCrm: true, requestId: "req-1" },
  });
  const plain = setterLogOnto(fromDialer({ durationSec: 0 }), { user: "Dana Setter", outcome: "answered", durationSec: 42, mode: "outbound", fromMole: false }, null);
  assert.deepEqual([plain.durationSec, plain.mode, "voicemailDrop" in plain, plain.dialer?.requestId, plain.dialer?.fromCrm], [42, "outbound", false, undefined, true]);
});

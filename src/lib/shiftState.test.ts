/**
 * The Power Dialer's shift rules: what the page shows from the dialer frame's
 * messages, and which campaigns a shift can start on.
 * Run: `npx tsx --test src/lib/shiftState.test.ts`
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  SHIFT_START,
  lastUsedFirst,
  leavingNeedsPause,
  shiftBarLabel,
  shiftEndReason,
  shiftReducer,
  type FrameMessage,
  type ShiftState,
} from "./shiftState";
import { shiftCampaignRow } from "../../api/dialer/campaigns";

function run(messages: FrameMessage[], start: ShiftState = SHIFT_START): ShiftState {
  return messages.reduce((s, m, i) => shiftReducer(s, m, 1_000 + i), start);
}

test("a call: started, read, saved, ended", () => {
  const s = run([
    { type: "shift_status", status: "paused" },
    { type: "shift_status", status: "ready" },
    { type: "call_started", phone: "+15125550142", name: "Dana Ortiz" },
    { type: "shift_status", status: "on_call" },
    { type: "call_lead", phone: "+15125550142", name: "Dana Ortiz", email: "dana@ortizroofing.com", lead_id: "L1", crm_contact_id: null },
  ]);
  assert.equal(s.status, "on_call");
  assert.equal(s.calls, 1);
  assert.equal(s.call?.email, "dana@ortizroofing.com");
  assert.equal(s.call?.leadId, "L1");

  const after = run(
    [
      { type: "outcome_saved", outcome: "APPT", outcome_label: "Appointment set", next: true },
      { type: "call_ended" },
    ],
    s,
  );
  assert.equal(after.call, null);
  assert.equal(after.log.length, 1);
  assert.equal(after.log[0].name, "Dana Ortiz");
  assert.equal(after.log[0].outcomeLabel, "Appointment set");
  assert.equal(after.calls, 1);
});

test("an outcome saved after the line emptied still names the person", () => {
  const s = run([
    { type: "call_started", phone: "+15125550177", name: "Marcus Bell" },
    { type: "call_ended" },
    { type: "outcome_saved", outcome: "NA", outcome_label: null, next: false },
  ]);
  assert.equal(s.log[0].name, "Marcus Bell");
  assert.equal(s.log[0].outcomeLabel, "NA");
});

test("a call_lead that comes after the call ended fills in that call, not a new one", () => {
  const s = run([
    { type: "call_started", phone: "+15125550142", name: null },
    { type: "call_ended" },
    { type: "call_lead", phone: "+15125550142", name: "Dana Ortiz", email: "dana@ortizroofing.com", lead_id: "L1", crm_contact_id: null },
    { type: "outcome_saved", outcome: "VM", outcome_label: "Voicemail", next: true },
  ]);
  assert.equal(s.calls, 1);
  assert.equal(s.call, null);
  assert.equal(s.lastCall?.name, "Dana Ortiz");
  assert.equal(s.log[0].name, "Dana Ortiz");
});

test("a repeated call_started for the same person is not a second call", () => {
  const s = run([
    { type: "call_started", phone: "+15125550142", name: "Dana Ortiz" },
    { type: "call_started", phone: "+15125550142", name: "Dana Ortiz" },
  ]);
  assert.equal(s.calls, 1);
});

test("sign-in, unknown statuses, and the end", () => {
  let s = run([{ type: "signed_out" }]);
  assert.equal(s.signedOut, true);
  s = run([{ type: "signed_in" }, { type: "shift_status", status: "dancing" }], s);
  assert.equal(s.signedOut, false);
  assert.equal(s.status, null);
  s = run([{ type: "shift_ended", reason: "ended" }, { type: "shift_status", status: "ready" }], s);
  assert.deepEqual(s.ended, { reason: "ended" });
  assert.equal(s.status, null, "nothing changes after the shift ended");
  assert.equal(shiftEndReason("ended"), null);
  assert.equal(shiftEndReason("Your session ended in the dialer."), "Your session ended in the dialer.");
});

test("only active campaigns that dial by themselves can run a shift", () => {
  assert.equal(shiftCampaignRow({ id: "a", name: "Fresh leads", status: "active", dial_method: "RATIO" }).canShift, true);
  const paused = shiftCampaignRow({ id: "b", name: "Webinar", status: "paused", dial_method: "RATIO" });
  assert.equal(paused.canShift, false);
  assert.match(paused.why ?? "", /Paused/);
  const manual = shiftCampaignRow({ id: "c", name: "Callbacks", status: "active", dial_method: "MANUAL" });
  assert.equal(manual.canShift, false);
  assert.match(manual.why ?? "", /Click-to-dial/);
  assert.equal(shiftCampaignRow({ id: "d", name: "Inbound", status: "active", dial_method: "inbound_man" }).canShift, false);
});

test("the bar on the other pages says what the shift is doing", () => {
  assert.equal(shiftBarLabel(SHIFT_START), "Opening…");
  assert.equal(shiftBarLabel(run([{ type: "signed_out" }])), "Sign in to the dialer");
  assert.equal(shiftBarLabel(run([{ type: "shift_status", status: "paused" }])), "Paused");
  assert.equal(shiftBarLabel(run([{ type: "shift_status", status: "problem" }])), "Not dialing");
  const onCall = run([
    { type: "call_started", phone: "+15125550142", name: "Dana Ortiz" },
    { type: "shift_status", status: "on_call" },
  ]);
  assert.equal(shiftBarLabel(onCall), "On a call with Dana Ortiz");
});

test("leaving pauses only when a call could still come", () => {
  assert.equal(leavingNeedsPause("ready", null), true);
  assert.equal(leavingNeedsPause("on_call", null), true);
  assert.equal(leavingNeedsPause("wrap_up", null), true);
  assert.equal(leavingNeedsPause("paused", "resume"), true);
  assert.equal(leavingNeedsPause("paused", null), false);
  assert.equal(leavingNeedsPause("ready", "pause"), false, "already on its way");
  assert.equal(leavingNeedsPause(null, null), false);
});

test("the last used campaign comes first, if it is still there", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
  assert.deepEqual(lastUsedFirst(list, "c").map((c) => c.id), ["c", "a", "b"]);
  assert.deepEqual(lastUsedFirst(list, "gone"), list);
  assert.deepEqual(lastUsedFirst(list, null), list);
});

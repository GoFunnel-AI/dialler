import { test } from "node:test";
import assert from "node:assert/strict";
import { POST_CALL_DISPOSITIONS, setStatusAfterClear, setStatusForOutcome } from "./dispositions";

test("every post-call outcome moves the set", () => {
  for (const d of POST_CALL_DISPOSITIONS) assert.ok(setStatusForOutcome(d.id), d.id);
});

test("cancel, no-show and reschedule outcomes", () => {
  assert.equal(setStatusForOutcome("cancelled"), "Cancelled");
  assert.equal(setStatusForOutcome("no-show"), "No Show");
  assert.equal(setStatusForOutcome("rescheduling"), "Rescheduled");
});

test("showed outcomes count as held; closed and deposit count as won", () => {
  for (const id of ["showed-fu", "showed-no-fu", "showed-lost", "showed-disqualified"]) {
    assert.equal(setStatusForOutcome(id), "Demo Completed", id);
  }
  assert.equal(setStatusForOutcome("showed-closed"), "Won");
  assert.equal(setStatusForOutcome("showed-deposit"), "Won");
});

test("unknown or empty ids change nothing", () => {
  assert.equal(setStatusForOutcome("nope"), null);
  assert.equal(setStatusForOutcome(null), null);
  assert.equal(setStatusForOutcome(undefined), null);
});

test("clearing an outcome puts the set back to Demo Booked only if that outcome set it", () => {
  assert.equal(setStatusAfterClear("Cancelled", "cancelled"), "Demo Booked");
  assert.equal(setStatusAfterClear("Won", "showed-closed"), "Demo Booked");
  assert.equal(setStatusAfterClear("Won", "cancelled"), "Won");
  assert.equal(setStatusAfterClear("Demo Booked", undefined), "Demo Booked");
});

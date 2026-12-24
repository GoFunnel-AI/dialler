/** Run: npx tsx --test server/engineRun.test.ts — the tick's pure pieces. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { failureBackoffSeconds } from "./engineRun.js";
import { leadSource, leadSourceSplit } from "./engineStatus.js";

test("M5: a lead that keeps failing waits longer each time: 1, 2, 4 … minutes, at most an hour", () => {
  assert.deepEqual([1, 2, 3, 4, 5, 6, 7, 8].map(failureBackoffSeconds), [60, 120, 240, 480, 960, 1920, 3600, 3600]);
});

test("M7: the dry run splits leads by where they came from (their id)", () => {
  assert.equal(leadSource("close-lead_abc"), "close");
  assert.equal(leadSource("gf-lead-123"), "dialer");
  assert.equal(leadSource("l-dana"), "crm");
  assert.deepEqual(
    leadSourceSplit(
      [{ lead_id: "close-1" }, { lead_id: "close-2" }, { lead_id: "gf-lead-1" }],
      [{ lead_id: "close-1", list_id: "urgent" }, { lead_id: "gf-lead-1", list_id: "stl" }, { lead_id: "close-2", list_id: "urgent" }],
    ),
    { close: { leads: 2, lists: { urgent: 2 } }, dialer: { leads: 1, lists: { stl: 1 } } },
  );
});

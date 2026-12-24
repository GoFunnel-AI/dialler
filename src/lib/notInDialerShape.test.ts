import { test } from "node:test";
import assert from "node:assert/strict";
import { notInDialerByLead } from "./notInDialerShape";

test("Not in dialer: only current members the dialer refused, with its reason", () => {
  const map = notInDialerByLead([
    { lead_id: "a", list_id: "stl", dialer_status: "not_in_dialer", dialer_reason: "Outside the US and Canada", exited_at: null },
    { lead_id: "b", list_id: "stl", dialer_status: "in_dialer", dialer_reason: null, exited_at: null },
    { lead_id: "c", list_id: "stl", dialer_status: "not_in_dialer", dialer_reason: "x", exited_at: "2026-12-24T10:00:00Z" },
    { lead_id: "d", list_id: "paid7", dialer_status: "not_in_dialer", dialer_reason: " ", exited_at: null },
    { lead_id: "a", list_id: "frt7", dialer_status: "not_in_dialer", dialer_reason: "second", exited_at: null },
  ]);
  assert.deepEqual([...map.keys()].sort(), ["a", "d"]);
  assert.deepEqual(map.get("a"), { listId: "stl", reason: "Outside the US and Canada" });
  assert.equal(map.get("d")?.reason, "The dialer didn't take this lead.");
  assert.equal(notInDialerByLead(null).size, 0);
});

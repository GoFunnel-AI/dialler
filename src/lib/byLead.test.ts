import assert from "node:assert/strict";
import { test } from "node:test";
import { byId, forLead } from "./byLead";

const list = [
  { id: "a", leadId: "l1" },
  { id: "b", leadId: "l2" },
  { id: "c", leadId: "l1" },
];

test("a lead's records come back in the list's order, the same as filter", () => {
  assert.deepEqual(forLead(list, "l1"), list.filter((r) => r.leadId === "l1"));
  assert.deepEqual(forLead(list, "nobody"), []);
});

test("a record by id, and nothing for an unknown or missing id", () => {
  assert.equal(byId(list, "b"), list[1]);
  assert.equal(byId(list, "z"), undefined);
  assert.equal(byId(list, undefined), undefined);
});

test("a new list is looked up afresh", () => {
  const next = [...list, { id: "d", leadId: "l1" }];
  assert.equal(forLead(next, "l1").length, 3);
  assert.equal(forLead(list, "l1").length, 2);
  assert.equal(byId(next, "d")?.id, "d");
});

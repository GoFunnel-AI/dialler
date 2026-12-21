import { test } from "node:test";
import assert from "node:assert/strict";
import { attemptFor, fillTemplate } from "./textTemplate";
import { DEFAULT_FIRST_DIAL_TEMPLATE } from "../types";

test("the first-dial template is filled for the lead", () => {
  assert.equal(
    fillTemplate(DEFAULT_FIRST_DIAL_TEMPLATE, { name: "Dana Ortiz", optInResource: "the Roofing Playbook" }, "Raff Talbot"),
    "Hey Dana, saw you just opted in for the Roofing Playbook. I'll give you a call within the next 30 minutes.",
  );
});

test("no resource on file reads 'the resource'; {User} is the sender's first name", () => {
  assert.equal(fillTemplate("{FirstName}, {User} here about {Resource}. {User}", { name: " Sam  Reyes " }, "Raff Talbot"), "Sam, Raff here about the resource. Raff");
});

test("a retry of the same words keeps its key; new words get a new key", () => {
  let n = 0;
  const newKey = () => `key-${++n}`;
  const first = attemptFor(null, "Hey Dana", newKey);
  assert.deepEqual(first, { body: "Hey Dana", key: "key-1" });
  assert.equal(attemptFor(first, "Hey Dana", newKey), first);
  assert.deepEqual(attemptFor(first, "Hey Dana!", newKey), { body: "Hey Dana!", key: "key-2" });
});

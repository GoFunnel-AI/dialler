import { test } from "node:test";
import assert from "node:assert/strict";
import { bookerPatch, leadHolder } from "./leadHolder";

const NOW = Date.parse("2026-12-22T19:00:00Z");
const later = new Date(NOW + 60_000).toISOString();
const earlier = new Date(NOW - 60_000).toISOString();
const blank = { setter: "", owner: "", firstDialBy: "", firstDialUntil: "", nurtureClaimedBy: "", nurtureClaimedUntil: "" };

test("a lead with no setter and no owner gets the booker as both", () => {
  assert.deepEqual(bookerPatch(blank, "Raff Talbot", NOW), { setter: "Raff Talbot", owner: "Raff Talbot" });
});

test("an existing owner is kept; only the setter is filled", () => {
  assert.deepEqual(bookerPatch({ ...blank, owner: "James Boon" }, "Raff Talbot", NOW), { setter: "Raff Talbot" });
});

test("a lead that already has a setter is left alone", () => {
  assert.deepEqual(bookerPatch({ ...blank, setter: "James Boon" }, "Raff Talbot", NOW), {});
});

test("a lead someone else holds is left alone", () => {
  const held = { ...blank, nurtureClaimedBy: "James Boon", nurtureClaimedUntil: later };
  assert.equal(leadHolder(held, "Raff Talbot", NOW), "James Boon");
  assert.deepEqual(bookerPatch(held, "Raff Talbot", NOW), {});
});

test("an expired hold or my own hold doesn't block it", () => {
  assert.deepEqual(bookerPatch({ ...blank, firstDialBy: "James Boon", firstDialUntil: earlier }, "Raff Talbot", NOW), {
    setter: "Raff Talbot",
    owner: "Raff Talbot",
  });
  assert.deepEqual(bookerPatch({ ...blank, firstDialBy: "Raff Talbot", firstDialUntil: later }, "Raff Talbot", NOW), {
    setter: "Raff Talbot",
    owner: "Raff Talbot",
  });
});

test("no signed-in name, no change", () => {
  assert.deepEqual(bookerPatch(blank, "", NOW), {});
});

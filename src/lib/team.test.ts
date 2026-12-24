import { test } from "node:test";
import assert from "node:assert/strict";
import { isAdminName, namesWithRole, parseTeam, withNames } from "./team";

test("parseTeam keeps named people with a known role, each once, sorted by name", () => {
  const team = parseTeam([
    { display_name: "Raff Talbot", role: "admin" },
    { display_name: " Dana Ortiz ", role: "setter" },
    { display_name: "Dana Ortiz", role: "closer" },
    { display_name: "", role: "setter" },
    { display_name: "Sam Reyes", role: "owner" },
    { display_name: 42, role: "setter" },
    null,
    { display_name: "Leo Park", role: "closer" },
  ]);
  assert.deepEqual(team, [
    { name: "Dana Ortiz", role: "setter" },
    { name: "Leo Park", role: "closer" },
    { name: "Raff Talbot", role: "admin" },
  ]);
});

test("parseTeam of nothing usable is an empty team", () => {
  assert.deepEqual(parseTeam(null), []);
  assert.deepEqual(parseTeam({ display_name: "Raff Talbot", role: "admin" }), []);
  assert.deepEqual(parseTeam([]), []);
});

test("namesWithRole lists one role; an admin is neither a setter nor a closer", () => {
  const team = parseTeam([
    { display_name: "Raff Talbot", role: "admin" },
    { display_name: "Dana Ortiz", role: "setter" },
  ]);
  assert.deepEqual(namesWithRole(team, "setter"), ["Dana Ortiz"]);
  assert.deepEqual(namesWithRole(team, "closer"), []);
});

test("withNames adds names seen on records after the team's, each once, skipping blanks", () => {
  assert.deepEqual(withNames(["Dana Ortiz"], ["Raff Talbot", "", null, undefined, " Dana Ortiz ", "Raff Talbot"]), [
    "Dana Ortiz",
    "Raff Talbot",
  ]);
  assert.deepEqual(withNames([], []), []);
});

test("isAdminName: only a named admin", () => {
  const team = parseTeam([
    { display_name: "Raff Talbot", role: "admin" },
    { display_name: "Dana Ortiz", role: "setter" },
  ]);
  assert.equal(isAdminName(team, "Raff Talbot"), true);
  assert.equal(isAdminName(team, "Dana Ortiz"), false);
  assert.equal(isAdminName(team, "Someone Else"), false);
  assert.equal(isAdminName(team, ""), false);
  assert.equal(isAdminName([], "Raff Talbot"), false);
});

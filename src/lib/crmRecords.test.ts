import { test } from "node:test";
import assert from "node:assert/strict";
import { diffEntities, emptyEntities, missedChanges, sortEntity, type Known } from "./crmRecords";
import type { Lead, Task } from "../types";

const lead = (id: string, name: string, createdAt = "2026-12-21T15:00:00Z") =>
  ({ id, name, createdAt }) as unknown as Lead;

test("first push saves every record; a second push of the same state saves nothing", () => {
  const known: Known = new Map();
  const state = { ...emptyEntities(), leads: [lead("l1", "Dana Ortiz"), lead("l2", "Sam Reyes")] };
  assert.deepEqual(
    diffEntities(known, state).map((c) => [c.key, c.id, c.rec ? "save" : "delete"]),
    [
      ["leads", "l1", "save"],
      ["leads", "l2", "save"],
    ],
  );
  assert.deepEqual(diffEntities(known, state), []);
});

test("an edited record is saved, an untouched one is not, a removed one is deleted", () => {
  const known: Known = new Map();
  const a = lead("l1", "Dana Ortiz");
  const b = lead("l2", "Sam Reyes");
  diffEntities(known, { ...emptyEntities(), leads: [a, b] });
  const edited = { ...a, name: "Dana Ortiz-Lee" };
  const task = { id: "t1", leadId: "l1", text: "Call back", dueAt: "2026-12-22T15:00:00Z" } as unknown as Task;
  const changes = diffEntities(known, { ...emptyEntities(), leads: [edited], tasks: [task] });
  assert.deepEqual(
    changes.map((c) => [c.key, c.id, c.rec ? "save" : "delete"]),
    [
      ["leads", "l1", "save"],
      ["leads", "l2", "delete"],
      ["tasks", "t1", "save"],
    ],
  );
  assert.equal(changes[0]!.rec, edited);
});

test("records loaded from the database are not saved back", () => {
  const known: Known = new Map();
  const loaded = { ...emptyEntities(), leads: [lead("l1", "Dana Ortiz")] };
  known.set("leads", new Map([["l1", loaded.leads[0]!]]));
  assert.deepEqual(diffEntities(known, loaded), []);
});

test("leads are kept newest first, chat oldest first", () => {
  const leads = sortEntity("leads", [lead("a", "Old", "2026-12-01T00:00:00Z"), lead("b", "New", "2026-12-20T00:00:00Z")]);
  assert.deepEqual(leads.map((l) => l.id), ["b", "a"]);
  const chat = sortEntity("chat", [
    { id: "m2", at: "2026-12-21T10:05:00Z" },
    { id: "m1", at: "2026-12-21T10:00:00Z" },
  ] as never);
  assert.deepEqual((chat as { id: string }[]).map((m) => m.id), ["m1", "m2"]);
});

test("after a reconnect: what others changed, added and deleted comes in", () => {
  const a = lead("l1", "Dana Ortiz");
  const b = lead("l2", "Sam Reyes");
  const known: Known = new Map([["leads", new Map([["l1", a], ["l2", b]])]]) as Known;
  const before: Known = new Map([["leads", new Map([["l1", a], ["l2", b]])]]) as Known;
  const changed = lead("l1", "Dana Ortiz-Lee");
  const added = lead("l3", "Kim Vale");
  const out = missedChanges(known, before, { ...emptyEntities(), leads: [changed, added] }, () => false);
  assert.deepEqual(out.map((c) => [c.id, c.rec ? "set" : "gone"]), [["l1", "set"], ["l3", "set"], ["l2", "gone"]]);
  assert.deepEqual(diffEntities(known, { ...emptyEntities(), leads: [changed, added] }), [], "nothing is saved back");
});

test("after a reconnect: unchanged records and changes made here are left alone", () => {
  const same = lead("l1", "Dana Ortiz");
  const old = lead("l2", "Sam Reyes");
  const mine = lead("l2", "Sam Reyes Jr");
  const sending = lead("l3", "Kim Vale");
  const known = new Map([["leads", new Map([["l1", same], ["l2", mine], ["l3", sending]])]]) as Known;
  const before = new Map([["leads", new Map([["l1", same], ["l2", old], ["l3", sending]])]]) as Known;
  const reordered = { createdAt: same.createdAt, name: same.name, id: "l1" } as unknown as Lead;
  const loaded = { ...emptyEntities(), leads: [reordered, old, lead("l3", "Kim")] };
  assert.deepEqual(missedChanges(known, before, loaded, (_key, id) => id === "l3"), []);
});

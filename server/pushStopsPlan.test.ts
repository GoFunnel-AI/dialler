/** Run: node --import tsx --test server/pushStopsPlan.test.ts */

import { test } from "node:test";
import assert from "node:assert/strict";
import { OPP_STATUSES, LEAD_STATUSES } from "../src/types.js";
import {
  dialablePhone,
  engineListsLive,
  MAX_SCOPE_LISTS,
  planStops,
  readDialerListIds,
  stopBodies,
  stopReason,
  stopScopes,
  type CrmContactRow,
  type CrmLeadRow,
  type CrmSetRow,
  type SentStop,
  type StopsRest,
} from "./pushStopsPlan.js";

test("the rule: booked, won or a bad fit stops; anything else doesn't", () => {
  const bySet = Object.fromEntries(OPP_STATUSES.map((s) => [s, stopReason("Potential", [s])]));
  assert.deepEqual(bySet, {
    "Demo Booked": "booked: Demo Booked",
    "Demo Completed": "booked: Demo Completed",
    "No Show": null,
    Cancelled: null,
    Rescheduled: "booked: Rescheduled",
    Won: "booked: Won",
    Lost: null,
  });
  const byLead = Object.fromEntries(LEAD_STATUSES.map((s) => [s, stopReason(s, [])]));
  assert.deepEqual(byLead, { Potential: null, Qualified: null, Unqualified: "lead: Unqualified", "Bad Fit": "lead: Bad Fit" });
});

test("the rule names the most advanced set, and a set comes before the lead's status", () => {
  assert.equal(stopReason("Potential", ["Cancelled", "Demo Booked", "Won"]), "booked: Won");
  assert.equal(stopReason("Bad Fit", ["No Show", "Rescheduled"]), "booked: Rescheduled");
  assert.equal(stopReason("Bad Fit", ["No Show", "Cancelled"]), "lead: Bad Fit");
});

test("only a usable US number can be stopped", () => {
  assert.equal(dialablePhone("(212) 555-0130"), "2125550130");
  assert.equal(dialablePhone("+1 212 555 0131"), "2125550131");
  assert.equal(dialablePhone("12125550132"), "2125550132");
  for (const bad of ["", "555-0130", "+44 20 7946 0958", "(012) 555-0130", "(212) 155-0130", "212555013"]) {
    assert.equal(dialablePhone(bad), null, bad);
  }
  assert.equal(dialablePhone(undefined), null);
});

const lead = (id: string, over: Partial<CrmLeadRow> = {}): CrmLeadRow => ({ id, status: "Potential", dnc: false, ...over });
const contact = (leadId: string, phone: string): CrmContactRow => ({ leadId, phone });
const set = (leadId: string, status: string): CrmSetRow => ({ leadId, status });
const sent = (phone10: string, leadId: string, reason = "booked: Demo Booked"): SentStop => ({ phone10, leadId, reason });

const DANA = "smoke-push-stops-dana";
const MARCUS = "smoke-push-stops-marcus";
const base = {
  leads: [lead(DANA), lead(MARCUS)],
  contacts: [contact(DANA, "(212) 555-0130"), contact(MARCUS, "(212) 555-0131")],
  sets: [] as CrmSetRow[],
  sent: [] as SentStop[],
  max: 1000,
};

test("a booked lead is stopped; a lead with no set is left on the list", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "Demo Booked")] });
  assert.deepEqual(plan.stop, [sent("2125550130", DANA)]);
  assert.deepEqual(plan.release, []);
  assert.equal(plan.wanted, 1);
});

test("a second run sends nothing", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "Demo Booked")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan, { stop: [], release: [], wanted: 1, waiting: 0 });
});

test("a set moving on (Demo Booked to Won) sends nothing new", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "Won")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan.stop, []);
  assert.deepEqual(plan.release, []);
});

test("cancelled and Potential again: the CRM's stop is released", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "Cancelled")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan.stop, []);
  assert.deepEqual(plan.release, ["2125550130"]);
});

test("a No Show releases too (release does not put them back on a list)", () => {
  const plan = planStops({ ...base, sets: [set(DANA, "No Show")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan.release, ["2125550130"]);
});

test("a Bad Fit or Unqualified lead is stopped with the lead's status as the reason", () => {
  const plan = planStops({ ...base, leads: [lead(DANA), lead(MARCUS, { status: "Bad Fit" })] });
  assert.deepEqual(plan.stop, [sent("2125550131", MARCUS, "lead: Bad Fit")]);
  const unq = planStops({ ...base, leads: [lead(DANA, { status: "Unqualified" }), lead(MARCUS)] });
  assert.deepEqual(unq.stop, [sent("2125550130", DANA, "lead: Unqualified")]);
});

test("Do Not Call leads are skipped both ways", () => {
  const booked = planStops({ ...base, leads: [lead(DANA, { dnc: true }), lead(MARCUS)], sets: [set(DANA, "Won")] });
  assert.deepEqual(booked.stop, []);
  const wasStopped = planStops({ ...base, leads: [lead(DANA, { dnc: true }), lead(MARCUS)], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(wasStopped.release, [], "a DNC lead's stop is left alone");
});

test("a lead with no usable phone is skipped", () => {
  const plan = planStops({
    ...base,
    contacts: [contact(DANA, ""), contact(MARCUS, "+44 20 7946 0958")],
    sets: [set(DANA, "Demo Booked"), set(MARCUS, "Won")],
  });
  assert.deepEqual(plan, { stop: [], release: [], wanted: 0, waiting: 0 });
});

test("every phone a booked lead has is stopped", () => {
  const plan = planStops({ ...base, contacts: [...base.contacts, contact(DANA, "212-555-0132")], sets: [set(DANA, "Demo Booked")] });
  assert.deepEqual(plan.stop.map((s) => s.phone10), ["2125550130", "2125550132"]);
});

test("a phone two leads share is stopped if either needs it, and kept stopped until neither does", () => {
  const shared = { ...base, contacts: [contact(DANA, "(212) 555-0130"), contact(MARCUS, "212.555.0130")] };
  assert.deepEqual(planStops({ ...shared, sets: [set(MARCUS, "Demo Booked")] }).stop, [sent("2125550130", MARCUS)]);
  const oneLeft = planStops({ ...shared, leads: [lead(DANA, { status: "Bad Fit" }), lead(MARCUS)], sent: [sent("2125550130", MARCUS)] });
  assert.deepEqual(oneLeft.release, []);
  assert.deepEqual(planStops({ ...shared, sent: [sent("2125550130", MARCUS)] }).release, ["2125550130"]);
});

test("a deleted lead's stop is released; nothing the CRM didn't send is ever released", () => {
  const plan = planStops({ ...base, leads: [lead(MARCUS)], contacts: [contact(MARCUS, "(212) 555-0131")], sent: [sent("2125550130", DANA)] });
  assert.deepEqual(plan.release, ["2125550130"]);
  assert.deepEqual(planStops(base).release, []);
});

test("a contact whose lead is gone stops nothing", () => {
  const plan = planStops({ ...base, leads: [], sets: [set(DANA, "Won")] });
  assert.deepEqual(plan.stop, []);
});

test("over the per-run cap, the rest wait for the next run", () => {
  const leads = Array.from({ length: 5 }, (_, i) => lead(`L${i}`, { status: "Bad Fit" }));
  const contacts = leads.map((l, i) => contact(l.id, `(212) 555-013${i}`));
  const old = [sent("2125550140", "gone-1"), sent("2125550141", "gone-2"), sent("2125550142", "gone-3")];
  const plan = planStops({ leads, contacts, sets: [], sent: old, max: 2 });
  assert.equal(plan.stop.length, 2);
  assert.equal(plan.release.length, 2);
  assert.equal(plan.waiting, 3 + 1);
  assert.equal(plan.wanted, 5);
});

// ---- Scope: stops reach every dialer list except the engine's (plan §6, Phase 1 PR 6) ----

const OLD_SMART = "0b5a2c1e-7d3f-4a8b-9c6d-1e2f3a4b5c01";
const OLD_REFERRALS = "0b5a2c1e-7d3f-4a8b-9c6d-1e2f3a4b5c02";
const ENGINE_DIRECT = "0b5a2c1e-7d3f-4a8b-9c6d-1e2f3a4b5c03";
const ENGINE_WEB_DIRECT = "0b5a2c1e-7d3f-4a8b-9c6d-1e2f3a4b5c04";

test("scope: every dialer list except the engine's lists", () => {
  const scopes = stopScopes([OLD_SMART, ENGINE_DIRECT, OLD_REFERRALS, ENGINE_WEB_DIRECT], [ENGINE_DIRECT, null, ENGINE_WEB_DIRECT]);
  assert.deepEqual(scopes, [{ list_ids: [OLD_SMART, OLD_REFERRALS] }]);
});

test("scope never names an engine list, whatever the letter case", () => {
  const scopes = stopScopes([OLD_SMART, ENGINE_DIRECT.toUpperCase()], [ENGINE_DIRECT]);
  const named = scopes.flatMap((s) => s.list_ids);
  assert.ok(!named.includes(ENGINE_DIRECT) && !named.includes(ENGINE_DIRECT.toUpperCase()));
  assert.deepEqual(named, [OLD_SMART]);
});

test("stopScopes with no engine ids keeps every list (not used while the engine is not live: the stop is unscoped then)", () => {
  assert.deepEqual(stopScopes([OLD_SMART, OLD_REFERRALS], [null, null, null]), [{ list_ids: [OLD_SMART, OLD_REFERRALS] }]);
  assert.deepEqual(stopScopes([OLD_SMART, OLD_REFERRALS], []), [{ list_ids: [OLD_SMART, OLD_REFERRALS] }]);
});

test("scope: nothing left (only engine lists, or no lists) means no scope at all", () => {
  assert.deepEqual(stopScopes([ENGINE_DIRECT], [ENGINE_DIRECT]), []);
  assert.deepEqual(stopScopes([], []), []);
});

test("scope over 100 lists is split into requests of at most 100", () => {
  const ids = Array.from({ length: 205 }, (_, i) => `0b5a2c1e-7d3f-4a8b-9c6d-${String(i).padStart(12, "0")}`);
  const scopes = stopScopes(ids, [ids[7]]);
  assert.deepEqual(scopes.map((s) => s.list_ids.length), [MAX_SCOPE_LISTS, MAX_SCOPE_LISTS, 4]);
  assert.ok(!scopes.some((s) => s.list_ids.includes(ids[7])));
});

const STOP = { phone: "+12125550130", reason: "CRM: booked: Demo Booked" };

test("empty scope: no stop request at all (never an unscoped stop)", () => {
  assert.deepEqual(stopBodies([STOP], []), []);
  assert.deepEqual(stopBodies([STOP], [{ list_ids: [] }]), []);
});

test("every stop request carries a scope of list ids; nothing to stop sends nothing", () => {
  const bodies = stopBodies([STOP], stopScopes([OLD_SMART, ENGINE_DIRECT], [ENGINE_DIRECT]));
  assert.deepEqual(bodies, [{ stops: [STOP], scope: { list_ids: [OLD_SMART] } }]);
  for (const b of bodies) assert.ok(Array.isArray(b.scope.list_ids) && b.scope.list_ids.length > 0);
  assert.deepEqual(stopBodies([], [{ list_ids: [OLD_SMART] }]), []);
});

test("reading the dialer's lists follows every page", async () => {
  const calls: string[] = [];
  const rest: StopsRest = async (method, path) => {
    calls.push(`${method} ${path}`);
    if (!path.includes("after=")) return { status: 200, body: { data: [{ id: OLD_SMART }], has_more: true, next_after: OLD_SMART } };
    return { status: 200, body: { data: [{ id: OLD_REFERRALS }, { id: ENGINE_DIRECT }], has_more: false, next_after: null } };
  };
  assert.deepEqual(await readDialerListIds(rest), [OLD_SMART, OLD_REFERRALS, ENGINE_DIRECT]);
  assert.deepEqual(calls, ["GET /lists?limit=100", `GET /lists?limit=100&after=${OLD_SMART}`]);
});

test("the dialer's lists can't be read: it throws, so no stop goes out with a partial scope", async () => {
  const refused: StopsRest = async () => ({ status: 403, body: { error: { code: "forbidden", message: "Actions are off" } } });
  await assert.rejects(readDialerListIds(refused), /lists: 403 forbidden/);
  let page = 0;
  const brokenSecondPage: StopsRest = async () =>
    ++page === 1 ? { status: 200, body: { data: [{ id: OLD_SMART }], has_more: true, next_after: OLD_SMART } } : { status: 429, body: {} };
  await assert.rejects(readDialerListIds(brokenSecondPage), /lists: 429/);
});

test("engine not live (no gf_list_id anywhere, today): the stop goes out unscoped, exactly as before", () => {
  assert.equal(engineListsLive([]), false);
  assert.equal(engineListsLive([null, null, null]), false);
  const bodies = stopBodies([STOP], "unscoped");
  assert.deepEqual(bodies, [{ stops: [STOP] }]);
  assert.ok(!("scope" in bodies[0]), "no scope key at all: every list, hidden hand-dial and inbound lists included");
});

test("engine live (one gf_list_id set): the stop is scoped to every list but the engine's", () => {
  const engine = [null, ENGINE_DIRECT, null];
  assert.equal(engineListsLive(engine), true);
  const bodies = stopBodies([STOP], stopScopes([OLD_SMART, OLD_REFERRALS, ENGINE_DIRECT], engine));
  assert.deepEqual(bodies, [{ stops: [STOP], scope: { list_ids: [OLD_SMART, OLD_REFERRALS] } }]);
  assert.deepEqual(stopBodies([STOP], stopScopes([ENGINE_DIRECT], engine)), [], "only engine lists: nothing sent, never unscoped");
});

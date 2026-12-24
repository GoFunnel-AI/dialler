/** Run: npx tsx --test server/engineSetupPlan.test.ts */

import { test } from "node:test";
import assert from "node:assert/strict";
import { LIST_IDS, type ListId } from "../src/lib/engine/lists.js";
import {
  CAMPAIGN_SETTINGS,
  DIALED_LISTS,
  cadenceFor,
  cadenceProblem,
  campaignSpecs,
  dbUpdates,
  existingIds,
  listName,
  manualSteps,
  planSetup,
  type CadenceCall,
  type DialerState,
  type EngineListRow,
} from "./engineSetupPlan.js";

const EMPTY: DialerState = { campaigns: [], lists: [] };
const NO_ROWS: EngineListRow[] = LIST_IDS.map((list_id) => ({ list_id, gf_campaign_id: null, gf_list_id: null }));
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** The dialer as it looks once everything exists (campaign ids 1xx, list ids 2xx), optionally attached. */
function fullState(attached = false): DialerState {
  const specs = campaignSpecs();
  const listIds = Object.fromEntries(DIALED_LISTS.map((id, i) => [id, uuid(200 + i)])) as Record<string, string>;
  return {
    campaigns: specs.map((s, i) => ({
      id: uuid(100 + i),
      name: s.name,
      status: "paused",
      lists: attached ? s.lists.map((l) => ({ list_id: listIds[l.listId], name: listName(l.listId), priority: l.priority })) : [],
    })),
    lists: DIALED_LISTS.map((id) => ({ id: listIds[id], name: listName(id), campaign_ids: [] })),
  };
}

test("campaigns: Urgent (1) and Speed To Lead (2) share one campaign and sit on no other (§8a.21)", () => {
  const specs = campaignSpecs();
  const stl = specs.filter((s) => s.lists.some((l) => l.listId === "urgent" || l.listId === "stl"));
  assert.equal(stl.length, 1);
  assert.deepEqual(stl[0].lists, [{ listId: "urgent", priority: 1 }, { listId: "stl", priority: 2 }]);
  assert.equal(stl[0].name, "Engine · Speed To Lead");
});

test("campaigns: every other dialed list has its own campaign with only itself; Nurture has none", () => {
  const specs = campaignSpecs();
  assert.equal(specs.length, 13);
  const others: ListId[] = ["direct", "optin", "organic7", "paid7", "organic730", "paid730", "web_optin", "web_direct", "nscars", "snc14", "rga", "frt7"];
  for (const id of others) {
    const holding = specs.filter((s) => s.lists.some((l) => l.listId === id));
    assert.equal(holding.length, 1, id);
    assert.deepEqual(holding[0].lists, [{ listId: id, priority: 1 }], id);
  }
  assert.ok(!specs.some((s) => s.lists.some((l) => l.listId === "nurture")));
});

test("create arguments: campaigns call 8am–7pm lead-local; lists are empty and on no campaign", () => {
  const plan = planSetup(EMPTY, NO_ROWS);
  assert.deepEqual(CAMPAIGN_SETTINGS, { callStartMinute: 480, callEndMinute: 1140, stateCallingHours: false });
  for (const c of plan.campaigns) assert.deepEqual(c.args, { name: c.spec.name, callStartMinute: 480, callEndMinute: 1140, stateCallingHours: false });
  assert.equal(plan.lists.length, 14);
  for (const l of plan.lists) {
    assert.equal(l.args.kind, "empty");
    assert.ok(!("campaignId" in l.args), "a paused campaign can't take a new list");
  }
});

const calls = (id: ListId) => cadenceFor(id).cadence.buckets[0].steps.filter((s): s is CadenceCall => s.kind === "call");
const ends = (id: ListId) => {
  const b = cadenceFor(id).cadence.buckets[0];
  return [b.onAnswer, b.onFinish];
};

test("cadence: Urgent is one double dial at priority 99, on answer remove, on finish keep", () => {
  assert.deepEqual(calls("urgent"), [{ kind: "call", double: true, priority: 99 }]);
  assert.deepEqual(ends("urgent"), ["remove", "keep"]);
  assert.equal(cadenceFor("urgent").placeholder, false);
});

test("cadence: Speed To Lead double dials on entry then every 4 hours within 24 h, remove / remove", () => {
  const steps = cadenceFor("stl").cadence.buckets[0].steps;
  let at = 0;
  const times: number[] = [];
  for (const s of steps) {
    if (s.kind === "wait") at += s.minutes;
    else {
      assert.equal(s.double, true);
      times.push(at / 60);
    }
  }
  assert.deepEqual(times, [0, 4, 8, 12, 16, 20]);
  assert.deepEqual(ends("stl"), ["remove", "remove"]);
});

test("cadence: chain and webinar lists remove / remove; Webinar Direct's first call at 90; marked placeholder", () => {
  for (const id of ["direct", "optin", "organic7", "paid7", "organic730", "paid730", "web_optin", "web_direct"] as ListId[]) {
    assert.deepEqual(ends(id), ["remove", "remove"], id);
    assert.equal(cadenceFor(id).placeholder, true, id);
  }
  assert.equal(calls("web_direct")[0].priority, 90);
  assert.equal(calls("web_optin")[0].priority, undefined);
});

test("cadence: post-booking lists and 7FRT keep / keep", () => {
  for (const id of ["nscars", "snc14", "rga", "frt7"] as ListId[]) assert.deepEqual(ends(id), ["keep", "keep"], id);
});

test("cadence: every one passes GoFunnel's rules; Nurture has none; a bad one is caught", () => {
  for (const id of DIALED_LISTS) assert.equal(cadenceProblem(cadenceFor(id).cadence), null, id);
  assert.throws(() => cadenceFor("nurture"));
  const bad = { version: 1 as const, buckets: [{ steps: [{ kind: "wait" as const, minutes: 5 }, { kind: "call" as const, double: false }], position: "top" as const, onAnswer: "remove" as const, onFinish: "remove" as const }] as [never] };
  assert.match(cadenceProblem(bad) ?? "", /start with a call/);
});

test("idempotent: nothing exists → create all; everything exists → create nothing", () => {
  const fresh = planSetup(EMPTY, NO_ROWS);
  assert.equal(fresh.campaigns.filter((c) => !c.existing).length, 13);
  assert.equal(fresh.lists.filter((l) => !l.existing).length, 14);
  assert.deepEqual(fresh.problems, []);

  const again = planSetup(fullState(), NO_ROWS);
  assert.equal(again.campaigns.filter((c) => !c.existing).length, 0);
  assert.equal(again.lists.filter((l) => !l.existing).length, 0);
  assert.deepEqual(again.problems, []);
});

test("idempotent: names match ignoring case and spacing; the id in crm_engine_lists wins over the name", () => {
  const state = fullState();
  state.lists[0] = { ...state.lists[0], name: "  engine ·   URGENT dials " };
  state.lists.push({ id: uuid(999), name: "Renamed by Raff" });
  const rows = NO_ROWS.map((r) => (r.list_id === "stl" ? { ...r, gf_list_id: uuid(999) } : r));
  const plan = planSetup(state, rows);
  assert.equal(plan.lists.find((l) => l.listId === "urgent")?.existing?.id, uuid(200));
  assert.equal(plan.lists.find((l) => l.listId === "stl")?.existing?.id, uuid(999));
  assert.deepEqual(plan.problems, []);
});

test("problems: a saved id the dialer doesn't have, two of the same name, Urgent and STL on different campaigns", () => {
  const gone = planSetup(EMPTY, NO_ROWS.map((r) => (r.list_id === "rga" ? { ...r, gf_list_id: uuid(5) } : r)));
  assert.equal(gone.problems.length, 1);
  assert.equal(gone.lists.find((l) => l.listId === "rga")?.existing, null);

  const twice = planSetup({ campaigns: [], lists: [{ id: uuid(1), name: listName("frt7") }, { id: uuid(2), name: listName("frt7") }] }, NO_ROWS);
  assert.match(twice.problems.join(), /2 lists named "Engine · 7FRT Lifetime"/);

  const split = planSetup(fullState(), NO_ROWS.map((r) => (r.list_id === "urgent" ? { ...r, gf_campaign_id: uuid(100) } : r.list_id === "stl" ? { ...r, gf_campaign_id: uuid(101) } : r)));
  assert.match(split.problems.join(), /must share one/);
});

test("crm_engine_lists: Urgent and Speed To Lead get the same campaign; only rows that differ; never Nurture", () => {
  const plan = planSetup(fullState(), NO_ROWS);
  const ids = existingIds(plan);
  const ups = dbUpdates(plan, ids, NO_ROWS);
  assert.equal(ups.length, 14);
  const urgent = ups.find((u) => u.list_id === "urgent")!;
  const stl = ups.find((u) => u.list_id === "stl")!;
  assert.equal(urgent.gf_campaign_id, stl.gf_campaign_id);
  assert.notEqual(urgent.gf_list_id, stl.gf_list_id);
  assert.ok(!ups.some((u) => u.list_id === "nurture"));
  const saved = NO_ROWS.map((r) => ups.find((u) => u.list_id === r.list_id) ?? r);
  assert.deepEqual(dbUpdates(plan, ids, saved), []);
});

test("runbook: attach steps for what isn't attached; none once attached at the right priority", () => {
  const before = planSetup(fullState(), NO_ROWS);
  const steps = manualSteps(before, fullState(), existingIds(before));
  assert.match(steps[0], /attach the list "Engine · Urgent Dials" at priority 1; attach the list "Engine · Speed To Lead" at priority 2/);
  assert.match(steps.join("\n"), /Switch each campaign on .* owner's OK/);

  const attached = fullState(true);
  const done = manualSteps(planSetup(attached, NO_ROWS), attached, existingIds(planSetup(attached, NO_ROWS)));
  assert.ok(!done.some((s) => /attach the list/.test(s)));
});

test("runbook: a wrong priority, a stray list, and Urgent also on another campaign are all called out", () => {
  const state = fullState(true);
  state.campaigns[0].lists![1].priority = 1;
  state.campaigns[1].lists!.push({ list_id: uuid(200), name: listName("urgent"), priority: 1 });
  state.lists[0].campaign_ids = [uuid(100), uuid(101)];
  const plan = planSetup(state, NO_ROWS);
  const steps = manualSteps(plan, state, existingIds(plan)).join("\n");
  assert.match(steps, /set "Engine · Speed To Lead" to priority 2 \(now 1\)/);
  assert.match(steps, /take off the list "Engine · Urgent Dials"/);
  assert.match(plan.notes.join(), /"Engine · Urgent Dials" is also on the campaign "Engine · Direct Bookings \(No Triage\)"/);
});

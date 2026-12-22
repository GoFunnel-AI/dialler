/** Run: node --import tsx --test server/dncPushPlan.test.ts */

import { test } from "node:test";
import assert from "node:assert/strict";
import type { GofunnelAnswer } from "./gofunnel.js";
import {
  DNC_REASON,
  planDncPush,
  readAdd,
  readCheck,
  readRemove,
  runDncPush,
  wantedNumbers,
  type DncRest,
  type DncRow,
  type DncStore,
} from "./dncPushPlan.js";

const DANA = "3105550120";
const MARCO = "3105550121";
const RITA = "3105550122";

/** The crm_dialer_dnc table and the DNC leads' contact phones, in memory. */
function fakeStore(wanted: unknown[], rows: DncRow[] = []) {
  const table = new Map(rows.map((r) => [r.phone10, { ...r }]));
  const store: DncStore & { wanted: unknown[]; table: typeof table } = {
    wanted,
    table,
    async wantedPhones() {
      return store.wanted;
    },
    async rows() {
      return [...table.values()].map((r) => ({ ...r }));
    },
    async save(saved) {
      for (const r of saved) table.set(r.phone10, { ...r });
    },
    async drop(phones) {
      for (const p of phones) table.delete(p);
    },
  };
  return store;
}

/** The dialer's Do Not Call list, answering like /api/v1/dialer/dnc. */
function fakeDialer(onList: Record<string, string> = {}) {
  const list = new Map(Object.entries(onList));
  const calls: { method: string; path: string; body?: unknown }[] = [];
  let failNext: GofunnelAnswer<unknown> | Error | null = null;
  const rest: DncRest = async (method, path, body) => {
    calls.push({ method, path, body });
    if (failNext) {
      const f = failNext;
      failNext = null;
      if (f instanceof Error) throw f;
      return f;
    }
    if (method === "GET" && path.startsWith("/dnc?phone=")) {
      const phones = decodeURIComponent(path.slice("/dnc?phone=".length)).split(",");
      return {
        status: 200,
        body: {
          data: phones.map((phone) =>
            list.has(phone)
              ? { phone, on_list: true, source: list.get(phone), added_at: "2026-12-22T10:00:00.000Z", removable_by_api: list.get(phone) === "api" }
              : { phone, on_list: false, source: null, added_at: null, removable_by_api: false },
          ),
          invalid: [],
        },
      };
    }
    const phones = (body as { phones: string[] }).phones;
    if (method === "POST" && path === "/dnc") {
      let newly = 0;
      for (const p of phones) if (!list.has(p)) (list.set(p, "api"), newly++);
      return { status: 200, body: { added: phones, newly_added: newly, invalid: [] } };
    }
    if (method === "POST" && path === "/dnc/remove") {
      const removed = phones.filter((p) => list.get(p) === "api");
      const refused = phones.filter((p) => list.has(p) && list.get(p) !== "api").map((phone) => ({ phone, source: list.get(phone), why: "Added in the dialer" }));
      for (const p of removed) list.delete(p);
      return { status: 200, body: { removed, not_on_list: phones.filter((p) => !removed.includes(p) && !refused.some((r) => r.phone === p)), refused, invalid: [] } };
    }
    throw new Error(`unexpected ${method} ${path}`);
  };
  return {
    rest,
    list,
    calls,
    failWith(answer: GofunnelAnswer<unknown> | Error) {
      failNext = answer;
    },
    writes: () => calls.filter((c) => c.method === "POST"),
  };
}

test("wanted numbers: every usable US phone, once; junk is skipped", () => {
  const wanted = wantedNumbers(["(310) 555-0120", "+1 310 555 0120", "310.555.0121", "555-0122", "", null, 42, "+44 20 7946 0958"]);
  assert.deepEqual([...wanted].sort(), [DANA, MARCO]);
});

test("plan: check what's new, remove only the CRM's own numbers, forget the rest", () => {
  const plan = planDncPush(new Set([DANA, MARCO]), [
    { phone10: MARCO, ours: true },
    { phone10: RITA, ours: true },
    { phone10: "3105550123", ours: false, source: "dnc_page" },
  ]);
  assert.deepEqual(plan, { check: [DANA], remove: [RITA], forget: ["3105550123"] });
});

test("a DNC lead's number is checked, then added, and remembered as the CRM's", async () => {
  const store = fakeStore(["(310) 555-0120"]);
  const dialer = fakeDialer();
  const counts = await runDncPush(store, dialer.rest);
  assert.equal(counts.added, 1);
  assert.equal(counts.error, null);
  assert.equal(dialer.list.get("+13105550120"), "api");
  assert.deepEqual(store.table.get(DANA), { phone10: DANA, ours: true });
  const [check, add] = dialer.calls;
  assert.equal(check.method, "GET");
  assert.deepEqual(add, { method: "POST", path: "/dnc", body: { phones: ["+13105550120"], reason: DNC_REASON } });
});

test("a second run sends nothing", async () => {
  const store = fakeStore(["(310) 555-0120"]);
  const dialer = fakeDialer();
  await runDncPush(store, dialer.rest);
  const before = dialer.calls.length;
  const counts = await runDncPush(store, dialer.rest);
  assert.equal(dialer.calls.length, before, "no dialer request at all");
  assert.deepEqual({ ...counts, error: counts.error }, {
    wanted: 1, checked: 0, alreadyOn: 0, added: 0, removed: 0, notRemoved: 0, forgotten: 0, waiting: 0, error: null,
  });
});

test("clearing dnc takes the CRM's number off the dialer's list", async () => {
  const store = fakeStore(["(310) 555-0120"]);
  const dialer = fakeDialer();
  await runDncPush(store, dialer.rest);
  store.wanted = [];
  const counts = await runDncPush(store, dialer.rest);
  assert.equal(counts.removed, 1);
  assert.equal(dialer.list.has("+13105550120"), false);
  assert.equal(store.table.size, 0);
  assert.deepEqual(dialer.writes().at(-1), { method: "POST", path: "/dnc/remove", body: { phones: ["+13105550120"] } });
});

test("a number already on the dialer's list is never sent and never taken off", async () => {
  // Put on through the API by someone else: the dialer itself would let an API key remove it.
  const store = fakeStore(["(310) 555-0121"]);
  const dialer = fakeDialer({ "+13105550121": "api" });
  const first = await runDncPush(store, dialer.rest);
  assert.equal(first.alreadyOn, 1);
  assert.equal(first.added, 0);
  assert.deepEqual(store.table.get(MARCO), { phone10: MARCO, ours: false, source: "api" });
  assert.equal(dialer.writes().length, 0);

  store.wanted = [];
  const second = await runDncPush(store, dialer.rest);
  assert.equal(second.forgotten, 1);
  assert.equal(dialer.writes().length, 0, "no remove sent");
  assert.equal(dialer.list.get("+13105550121"), "api", "still on the dialer's list");
  assert.equal(store.table.size, 0);
});

test("a number another DNC lead still has stays on the list", async () => {
  const store = fakeStore(["(310) 555-0120", "310-555-0120"]);
  const dialer = fakeDialer();
  await runDncPush(store, dialer.rest);
  store.wanted = ["310-555-0120"]; // one of the two leads is cleared
  const counts = await runDncPush(store, dialer.rest);
  assert.equal(counts.removed, 0);
  assert.equal(dialer.list.has("+13105550120"), true);
  assert.equal(dialer.writes().length, 1, "only the first add");
});

test("a CRM number someone re-added in the dialer is refused and forgotten, not retried", async () => {
  const store = fakeStore([], [{ phone10: DANA, ours: true }]);
  const dialer = fakeDialer({ "+13105550120": "dnc_page" });
  const counts = await runDncPush(store, dialer.rest);
  assert.equal(counts.removed, 0);
  assert.equal(counts.notRemoved, 1);
  assert.equal(dialer.list.get("+13105550120"), "dnc_page");
  assert.equal(store.table.size, 0);
});

test("a refused add records nothing and is tried again next run", async () => {
  const store = fakeStore(["(310) 555-0120"]);
  const dialer = fakeDialer();
  dialer.calls.length = 0;
  // The check succeeds; the add is turned down (rate limit).
  const rest: DncRest = async (method, path, body) => {
    if (method === "POST") return { status: 429, body: { error: { code: "rate_limited", message: "Slow down" } } };
    return dialer.rest(method, path, body);
  };
  const first = await runDncPush(store, rest);
  assert.equal(first.error, "add: 429 rate_limited");
  assert.equal(first.added, 0);
  assert.equal(first.waiting, 1);
  assert.equal(store.table.size, 0);

  const second = await runDncPush(store, dialer.rest);
  assert.equal(second.added, 1);
  assert.equal(second.error, null);
  assert.equal(store.table.get(DANA)?.ours, true);
});

test("a remove that never got an answer keeps the row, and the next run finishes it", async () => {
  const store = fakeStore([], [{ phone10: DANA, ours: true }]);
  const dialer = fakeDialer({ "+13105550120": "api" });
  dialer.failWith(new Error("The dialer took too long to answer."));
  const first = await runDncPush(store, dialer.rest);
  assert.equal(first.error, "The dialer took too long to answer.");
  assert.equal(store.table.get(DANA)?.ours, true);

  const second = await runDncPush(store, dialer.rest);
  assert.equal(second.removed, 1);
  assert.equal(store.table.size, 0);
});

test("a failed check stops the run before anything is added", async () => {
  const store = fakeStore(["(310) 555-0120"]);
  const dialer = fakeDialer();
  dialer.failWith({ status: 403, body: { error: { code: "api_access_disabled", message: "Off" } } });
  const counts = await runDncPush(store, dialer.rest);
  assert.equal(counts.error, "check: 403 api_access_disabled");
  assert.equal(dialer.writes().length, 0);
  assert.equal(store.table.size, 0);
});

test("reading answers: only numbers that were asked about count", () => {
  const check = readCheck(
    {
      data: [
        { phone: "+13105550120", on_list: true, source: "call_outcome" },
        { phone: "+13105550121", on_list: false },
        { phone: "+19995550199", on_list: true, source: "api" },
      ],
      invalid: ["+13105550122"],
    },
    [DANA, MARCO, RITA],
  );
  assert.deepEqual([...check.on], [[DANA, "call_outcome"]]);
  assert.deepEqual(check.off, [MARCO]);
  assert.deepEqual(check.invalid, [RITA]);

  assert.deepEqual(readAdd({ added: ["+13105550120"], newly_added: 1, invalid: ["+13105550121"] }, [DANA, MARCO]), {
    added: [DANA],
    invalid: [MARCO],
  });
  assert.deepEqual(
    readRemove({ removed: ["+13105550120"], not_on_list: ["+13105550121"], refused: [{ phone: "+13105550122", source: "dnc_page" }], invalid: [] }, [DANA, MARCO, RITA, "3105550123"]),
    { removed: [DANA], settled: [DANA, MARCO, RITA] },
  );
  assert.deepEqual(readCheck(null, [DANA]), { on: new Map(), off: [], invalid: [] });
});

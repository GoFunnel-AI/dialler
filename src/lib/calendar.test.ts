import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCalendarEvents } from "./calendar";
import { emptyEntities } from "./crmRecords";
import type { CrmState, Lead, Opportunity } from "../types";

const state = (leads: Partial<Lead>[], opportunities: Partial<Opportunity>[]) =>
  ({ ...emptyEntities(), leads, opportunities }) as unknown as CrmState;

test("no saved sets: an empty calendar (no made-up meetings or blocks)", () => {
  assert.deepEqual(buildCalendarEvents(state([], [])), []);
});

test("one booking per saved set with a call time; the closer is the lead's closer, never its owner", () => {
  const events = buildCalendarEvents(
    state(
      [{ id: "l1", name: "Dana Ortiz", setter: "Raff Talbot", owner: "Raff Talbot", closer: "" }],
      [
        { id: "o1", leadId: "l1", status: "Demo Booked", demoAt: "2026-12-23T19:00:00.000Z", setAt: "2026-12-22T15:00:00Z", bookedVia: "setter" },
        { id: "o2", leadId: "l1", status: "Won", demoAt: "2026-12-24T19:00:00.000Z", setAt: "2026-12-22T15:00:00Z" },
        { id: "o3", leadId: "l1", status: "Demo Booked", demoAt: "", setAt: "2026-12-22T15:00:00Z" },
        { id: "o4", leadId: "missing", status: "Demo Booked", demoAt: "2026-12-23T19:00:00.000Z", setAt: "2026-12-22T15:00:00Z" },
      ],
    ),
  );
  assert.deepEqual(
    events.map((e) => [e.oppId, e.type, e.setter, e.closer, e.title]),
    [["o1", "booking-triaged", "Raff Talbot", "", "Dana Ortiz · Raff"]],
  );
});

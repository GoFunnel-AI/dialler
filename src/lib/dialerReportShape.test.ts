/**
 * Run: node --import tsx --test src/lib/dialerReportShape.test.ts
 *
 * The answers below are the dialer `report` tool's real answer shapes
 * (gofunnel-test workspace, 2026-12-21), trimmed to a few hours.
 */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  NOT_OBSERVED,
  leaderboardRows,
  myDials,
  ratio,
  sumFigures,
  teamDialsPerHour,
  trimReport,
} from "./dialerReportShape";

const overview = {
  headline: {
    dials: 3,
    agentDials: 2,
    handled: 0,
    dropped: 0,
    conversations: 0,
    uniqueDials: 1,
    uniqueConnects: 1,
    uniqueConnectRate: 1,
    uniqueHandled: 0,
    conversationRate: 0,
    dropRate: "not_observed",
    handleRate: 0,
    talkSecs: 105,
    avgHandleSecs: "not_observed",
  },
  byDay: [],
  byHour: [
    { hour: 0, dials: 0, handled: 0, dropped: 0, conversations: 0 },
    { hour: 9, dials: 2, handled: 0, dropped: 0, conversations: 0 },
    { hour: 21, dials: 1, handled: 0, dropped: 0, conversations: 0 },
  ],
  dropRateByCampaign: [],
  agentFiltered: false,
  provenance: {
    window: { timezone: "America/New_York", preset: "today", startDay: "2026-12-21", endDay: "2026-12-21", includesToday: true },
    generatedAt: "2026-12-21T19:46:25.784Z",
    callFeedLastSeenAt: "2026-12-17T14:53:45.000Z",
    quietSince: null,
    truncated: false,
  },
};

const agents = {
  rows: [
    {
      dialerUserId: "35484d57-2d37-45f8-89cf-bc85c4c9398b",
      name: "eyad shawky",
      active: true,
      campaignName: null,
      agentDials: 2.6,
      agentDialsPerHour: 1.3,
      handled: 0,
      conversations: 0,
      conversationRate: "not_observed",
      talkSecs: 0,
      loggedInSecs: 7200,
      hoursDialed: 0,
    },
  ],
  idle: ["Kareem", "QA-Agent-2"],
  unassignedCallsTaken: 0,
  unassigned: { agentDials: 0.4, handled: 0, conversations: 0 },
  provenance: overview.provenance,
};

test("trimReport keeps the dialer's numbers and units", () => {
  const r = trimReport("today", overview, agents);
  assert.deepEqual(r.headline, {
    dials: 3,
    uniqueDials: 1,
    uniqueConnects: 1,
    uniqueConnectRate: 1,
    conversations: 0,
    conversationRate: 0,
  });
  assert.deepEqual(r.window, { timezone: "America/New_York", startDay: "2026-12-21", endDay: "2026-12-21" });
  assert.equal(r.generatedAt, "2026-12-21T19:46:25.784Z");
  assert.equal(r.unassignedDials, 0.4);
});

test("byHour is 24 hours of dials; an hour the dialer did not send is not_observed, not 0", () => {
  const r = trimReport("today", overview, agents);
  assert.equal(r.byHour.length, 24);
  assert.equal(r.byHour[0], 0);
  assert.equal(r.byHour[9], 2);
  assert.equal(r.byHour[21], 1);
  assert.equal(r.byHour[10], NOT_OBSERVED);
});

test("agents: people figures the row leaves out are not_observed; idle agents' activity is recorded zeros", () => {
  const r = trimReport("today", overview, agents);
  assert.equal(r.agents.length, 3);
  const [eyad, kareem] = r.agents;
  assert.equal(eyad!.agentDials, 2.6);
  assert.equal(eyad!.uniqueDials, NOT_OBSERVED);
  assert.equal(eyad!.uniqueConnects, NOT_OBSERVED);
  assert.equal(eyad!.idle, false);
  assert.equal(kareem!.name, "Kareem");
  assert.equal(kareem!.idle, true);
  assert.equal(kareem!.agentDials, 0);
  assert.equal(kareem!.conversations, 0);
  // The dialer says nothing about an idle agent's people: not 0, not recorded.
  assert.equal(kareem!.uniqueConnects, NOT_OBSERVED);
  assert.equal(kareem!.agentDialsPerHour, NOT_OBSERVED);
  // Per agent there is no connect rate: none is sent to the page.
  assert.equal("uniqueConnectRate" in eyad!, false);
});

test("a missing or unreadable answer gives not_observed everywhere, never 0", () => {
  const r = trimReport("wtd", null, "nonsense");
  assert.equal(r.headline.dials, NOT_OBSERVED);
  assert.equal(r.headline.uniqueConnectRate, NOT_OBSERVED);
  assert.ok(r.byHour.every((f) => f === NOT_OBSERVED));
  assert.deepEqual(r.agents, []);
  assert.equal(r.window, null);
});

test("ratio, sums and the team's dials per hour respect not_observed", () => {
  assert.equal(ratio(3, 1), 3);
  assert.equal(ratio(3, 0), null);
  assert.equal(ratio(NOT_OBSERVED, 1), NOT_OBSERVED);
  assert.equal(sumFigures([1, 2]), 3);
  assert.equal(sumFigures([1, NOT_OBSERVED]), NOT_OBSERVED);
  const r = trimReport("today", overview, agents);
  assert.equal(teamDialsPerHour(r.agents), 1.3); // 2.6 dials over 2 logged-in hours
});

test("leaderboard: agents joined to CRM people by name, idle last, unmatched people after", () => {
  const r = trimReport("today", overview, agents);
  const people = [{ name: "Dana Ortiz" }, { name: "Eyad  Shawky" }];
  const rows = leaderboardRows(r.agents, people);
  assert.deepEqual(
    rows.map((row) => [row.name, row.dialer?.idle ?? null, row.crm?.name ?? null]),
    [
      ["eyad shawky", false, "Eyad  Shawky"],
      ["Kareem", true, null],
      ["QA-Agent-2", true, null],
      ["Dana Ortiz", null, "Dana Ortiz"],
    ],
  );
  assert.deepEqual(
    leaderboardRows(null, people).map((row) => [row.name, row.dialer]),
    [
      ["Dana Ortiz", null],
      ["Eyad  Shawky", null],
    ],
  );
});

test("a timezone the browser can't format drops the window instead of breaking the page", () => {
  const bad = { ...overview, provenance: { ...overview.provenance, window: { ...overview.provenance.window, timezone: "EST5EDT " } } };
  assert.equal(trimReport("today", bad, {}).window, null);
});

// The dialer's directory as `GET /api/v1/dialer/agents` sends it (gofunnel-test, 2026-12-21), trimmed.
const directory = [
  { id: "35484d57-2d37-45f8-89cf-bc85c4c9398b", name: "eyad shawky", email: "es+agent@gofunnel.ai" },
  { id: "0408212f-a1a8-4b2f-9771-1d3d11fa6908", name: "Eyad Shawky", email: "es@gofunnel.ai" },
  { id: "04c1dd4c-0cf8-47d3-9608-87b03aad7726", name: "Kareem", email: "ka@gofunnel.ai" },
  { id: "ce699c96-32ec-4df1-966b-5c9f8ba189e2", name: "QA-Agent-2", email: null },
  { id: "65998ada-88c4-4450-8c94-1d64eeace4a9", name: "QA-Agent-2", email: null },
];

test("myDials: the caller's own row, by their seat's id or email, never by display name", () => {
  const r = trimReport("today", overview, agents);
  assert.deepEqual(myDials(r.agents, directory, "35484d57-2d37-45f8-89cf-bc85c4c9398b"), { dials: 2.6, why: null });
  assert.deepEqual(myDials(r.agents, directory, " ES+Agent@gofunnel.ai "), { dials: 2.6, why: null });
  assert.deepEqual(myDials(r.agents, directory, "35484D57-2D37-45F8-89CF-BC85C4C9398B"), { dials: 2.6, why: null });
});

test("myDials: an idle agent is a recorded 0, matched by the dialer's exact, unique name", () => {
  const r = trimReport("today", overview, agents);
  assert.deepEqual(myDials(r.agents, directory, "ka@gofunnel.ai"), { dials: 0, why: null });
  // "Eyad Shawky" is not in the report; "eyad shawky" (another agent) is. Case counts: no number.
  const eyadAdmin = myDials(r.agents, directory, "es@gofunnel.ai");
  assert.equal(eyadAdmin.dials, NOT_OBSERVED);
  assert.match(eyadAdmin.why ?? "", /no row/);
  // Two agents share the idle name "QA-Agent-2": we can't tell which one is idle.
  assert.equal(myDials(r.agents, directory, "ce699c96-32ec-4df1-966b-5c9f8ba189e2").dials, NOT_OBSERVED);
});

test("myDials: absent is not zero (no seat, unknown seat, a dial count the dialer did not record)", () => {
  const r = trimReport("today", overview, agents);
  assert.deepEqual(myDials(r.agents, directory, null), { dials: NOT_OBSERVED, why: "No dialer seat yet." });
  assert.equal(myDials(r.agents, directory, "  ").why, "No dialer seat yet.");
  const unknown = myDials(r.agents, directory, "nobody@licenseandscale.com");
  assert.equal(unknown.dials, NOT_OBSERVED);
  assert.match(unknown.why ?? "", /not found/);
  const notCounted = trimReport("today", overview, {
    ...agents,
    rows: [{ ...agents.rows[0], agentDials: "not_observed" }],
  });
  const eyad = myDials(notCounted.agents, directory, "es+agent@gofunnel.ai");
  assert.equal(eyad.dials, NOT_OBSERVED);
  assert.match(eyad.why ?? "", /not counted/);
});

test("gaps in the dialer's data read in plain words, never key names", () => {
  const withCaveats = {
    ...overview,
    provenance: {
      ...overview.provenance,
      caveats: [
        { measure: "dialer_dials", note: "No calls since Thu, Dec 17, 9:53 AM" },
        { measure: "dialer_unique_dials", note: "No calls since Thu, Dec 17, 9:53 AM" },
        { measure: "dialer_hold_time", status: "not_observed" },
      ],
    },
  };
  assert.deepEqual(trimReport("today", withCaveats, agents).caveats, [
    "Dials: No calls since Thu, Dec 17, 9:53 AM",
    "People dialed: No calls since Thu, Dec 17, 9:53 AM",
    "Hold time: not recorded",
  ]);
});

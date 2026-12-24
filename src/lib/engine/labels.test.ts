/** Run: npx tsx --test src/lib/engine/labels.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { hasLeadMagnetFunnel, is7frt, isOptIn, optedInto, paidOrOrganic } from "./labels.js";
import { lead, lists, T0, day } from "./testkit.js";

test("each Source word gets the right label", () => {
  const cases: [string, boolean][] = [
    ["Paid", true],
    ["paid - fb ads", true],
    ["Bizop", true],
    ["BizOp Webinar", true],
    ["Organic", false],
    ["organic (youtube)", false],
    ["Email", false],
    ["email newsletter", false],
    ["Lead Magnet", false],
    ["lead-magnet", false],
    ["YouTube", false], // unclear → organic for now (§8.2 default)
  ];
  for (const [source, paid] of cases) {
    assert.deepEqual(paidOrOrganic(source, null), { paid, labelSource: "source" }, source);
  }
});

test("Campaign Name never decides paid or organic while Source has a value", () => {
  assert.deepEqual(paidOrOrganic("Organic", "PAID // L&S // Existing Agencies"), { paid: false, labelSource: "source" });
  assert.deepEqual(paidOrOrganic("YouTube", "PAID // Beginners // Bizop"), { paid: false, labelSource: "source" });
  assert.deepEqual(paidOrOrganic("Paid", "ORGANIC // All Stages"), { paid: true, labelSource: "source" });
});

test("blank Source: Campaign Name prefix decides (§8a.18), else organic", () => {
  const cases: [string | null, boolean, string][] = [
    ["PAID // L&S // Existing Agencies", true, "campaign_name"],
    ["PAID // Beginners // Bizop", true, "campaign_name"],
    ["  paid//something", true, "campaign_name"],
    ["Winter bizop push", true, "campaign_name"],
    ["ORGANIC // All Stages", false, "campaign_name"],
    ["LEAD MAGNET // Agency Roadmap", false, "campaign_name"],
    ["7FRT Lifetime", false, "default"],
    ["Paid traffic test", false, "default"], // "paid" without the `PAID //` prefix is not enough
    [null, false, "default"],
  ];
  for (const source of [null, "", "   ", "unknown", "None"]) {
    for (const [campaign, paid, labelSource] of cases) {
      assert.deepEqual(paidOrOrganic(source, campaign), { paid, labelSource }, `${source} / ${campaign}`);
    }
  }
});

test("a blank Source is organic", () => {
  assert.deepEqual(paidOrOrganic(null, null), { paid: false, labelSource: "default" });
  assert.deepEqual(paidOrOrganic("", ""), { paid: false, labelSource: "default" });
});

test("paid label picks the Paid lists, organic the Organic ones", () => {
  const paid = lead({ source: null, campaignName: "PAID // L&S // Existing Agencies" });
  assert.deepEqual(lists(paid, T0 + day(2)), ["paid7"]);
  assert.deepEqual(lists(paid, T0 + day(9)), ["paid730"]);
  const organic = lead({ source: null, campaignName: "ORGANIC // All Stages" });
  assert.deepEqual(lists(organic, T0 + day(2)), ["organic7"]);
  assert.deepEqual(lists(organic, T0 + day(9)), ["organic730"]);
});

test("opt-in path: Source says lead magnet, or Funnels Entered has a lead-magnet: entry (either is enough)", () => {
  assert.equal(isOptIn({ source: "Lead Magnet", funnelsEntered: [] }), true);
  assert.equal(isOptIn({ source: null, funnelsEntered: [{ name: "lead-magnet:Agency Roadmap", at: null }] }), true);
  assert.equal(isOptIn({ source: "", funnelsEntered: [{ name: "Lead-Magnet: Cold Email Scripts", at: T0 }] }), true);
  assert.equal(isOptIn({ source: "Organic", funnelsEntered: [{ name: "webinar:evergreen", at: null }] }), false);
  assert.equal(isOptIn({ source: null, funnelsEntered: [] }), false);
  assert.equal(hasLeadMagnetFunnel([{ name: "free-course", at: null }]), false);
});

test("blank Source plus a Funnels Entered lead-magnet: entry puts the lead on Resource Opt-Ins", () => {
  const f = lead({ source: null, funnelsEntered: [{ name: "lead-magnet:Agency Roadmap", at: T0 }] });
  assert.deepEqual(lists(f, T0 + day(2)), ["optin"]);
});

test("Opted into: the lead magnet from Funnels Entered first, then Current Funnel, then Campaign Name", () => {
  const base = { funnelsEntered: [], currentFunnel: null, campaignName: null };
  assert.equal(optedInto(base), null);
  assert.equal(optedInto({ ...base, campaignName: "ORGANIC // All Stages" }), "ORGANIC // All Stages");
  assert.equal(optedInto({ ...base, currentFunnel: "Agency Roadmap", campaignName: "ORGANIC // All Stages" }), "Agency Roadmap");
  assert.equal(optedInto({ ...base, currentFunnel: "lead-magnet:Agency Roadmap" }), "Agency Roadmap");
  assert.equal(
    optedInto({
      funnelsEntered: [
        { name: "webinar:evergreen", at: T0 + day(2) },
        { name: "lead-magnet:Cold Email Scripts", at: T0 },
        { name: "lead-magnet:Agency Roadmap", at: T0 + day(1) },
      ],
      currentFunnel: "Offer Page",
      campaignName: "ORGANIC // All Stages",
    }),
    "Agency Roadmap",
  );
});

test("Campaign Name otherwise only identifies 7FRT", () => {
  for (const name of ["7FRT", "7 FRT Lifetime", "7-frt // agencies", "PAID // 7 - FRT"]) assert.equal(is7frt(name), true, name);
  for (const name of ["FRT", "ORGANIC // All Stages", "", null]) assert.equal(is7frt(name), false, String(name));
});

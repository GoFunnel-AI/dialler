import { test } from "node:test";
import assert from "node:assert/strict";
import { allClaims, claimCounts, claimDialRefusal, claimRenewalRefusal, claimText, liveClaim } from "./claims";

// Thu 24 Dec 2026, 10:00 AM ET.
const NOW = new Date("2026-12-24T15:00:00Z");
const ME = "Jordan Price";
const OTHER = "Casey Morgan";
const LIVE = "2026-12-26T15:00:00.000Z"; // Sat 26 Dec 10:00 AM ET
const LATER_TODAY = "2026-12-24T20:00:00.000Z"; // 3:00 PM ET
const ENDED = "2026-12-24T14:00:00.000Z";

test("a claim is live only with a holder and an end still ahead", () => {
  assert.deepEqual(liveClaim({ nurtureClaimedBy: ME, nurtureClaimedUntil: LIVE }, NOW.getTime()), { by: ME, until: LIVE });
  assert.equal(liveClaim({ nurtureClaimedBy: ME, nurtureClaimedUntil: ENDED }, NOW.getTime()), null);
  assert.equal(liveClaim({ nurtureClaimedBy: "", nurtureClaimedUntil: LIVE }, NOW.getTime()), null);
  assert.equal(liveClaim({ nurtureClaimedBy: ME, nurtureClaimedUntil: "not a date" }, NOW.getTime()), null);
  assert.equal(liveClaim({}, NOW.getTime()), null);
});

test("the badge reads Claimed by <name> until <time> (ET; the day when it isn't today)", () => {
  assert.match(claimText({ by: OTHER, until: LIVE }, ME, NOW), /^Claimed by Casey Morgan until 26 Dec 10:00\s?AM ET$/);
  assert.match(claimText({ by: OTHER, until: LATER_TODAY }, ME, NOW), /^Claimed by Casey Morgan until 3:00\s?PM ET$/);
  assert.match(claimText({ by: ME, until: LATER_TODAY }, ME, NOW), /^Claimed by you until/);
});

test("no renewal: I can't claim again while my claim is live (§8a.12)", () => {
  const refusal = claimRenewalRefusal({ nurtureClaimedBy: ME, nurtureClaimedUntil: LIVE }, ME, NOW);
  assert.ok(refusal);
  assert.match(refusal, /can't be renewed while it's live/);
  // Once it has ended I can claim it again.
  assert.equal(claimRenewalRefusal({ nurtureClaimedBy: ME, nurtureClaimedUntil: ENDED }, ME, NOW), null);
  // Not claimed: fine. Someone else's claim is refused elsewhere (leadHolder).
  assert.equal(claimRenewalRefusal({}, ME, NOW), null);
  assert.equal(claimRenewalRefusal({ nurtureClaimedBy: OTHER, nurtureClaimedUntil: LIVE }, ME, NOW), null);
});

test("another setter can't dial a claimed lead; the claimant and an admin can (§8.13)", () => {
  const lead = { nurtureClaimedBy: OTHER, nurtureClaimedUntil: LIVE };
  const refused = claimDialRefusal(lead, ME, false, NOW);
  assert.ok(refused);
  assert.match(refused, /^Claimed by Casey Morgan until 26 Dec/);
  assert.equal(claimDialRefusal(lead, OTHER, false, NOW), null);
  assert.equal(claimDialRefusal(lead, "Raff Talbot", true, NOW), null);
  assert.equal(claimDialRefusal({ ...lead, nurtureClaimedUntil: ENDED }, ME, false, NOW), null);
});

test("All Claims: every live claim, soonest to end first, with a count per setter", () => {
  const rows = allClaims(
    [
      { id: "a", name: "Dana Ortiz", nurtureClaimedBy: ME, nurtureClaimedUntil: LIVE, nurtureTaggedAt: "2026-12-24T15:00:00Z" },
      { id: "b", name: "Marcus Bell", nurtureClaimedBy: OTHER, nurtureClaimedUntil: LATER_TODAY, nurtureTaggedAt: "2026-12-22T20:00:00Z" },
      { id: "c", name: "Priya Shah", nurtureClaimedBy: OTHER, nurtureClaimedUntil: LIVE },
      { id: "d", name: "Sam Reyes", nurtureClaimedBy: ME, nurtureClaimedUntil: ENDED },
      { id: "e", name: "Lena Hart" },
    ],
    NOW,
  );
  assert.deepEqual(
    rows.map((r) => [r.leadName, r.by, r.claimedAt, r.msLeft]),
    [
      ["Marcus Bell", OTHER, "2026-12-22T20:00:00Z", 5 * 3600_000],
      ["Dana Ortiz", ME, "2026-12-24T15:00:00Z", 48 * 3600_000],
      ["Priya Shah", OTHER, null, 48 * 3600_000],
    ],
  );
  assert.deepEqual(claimCounts(rows), [
    { by: OTHER, count: 2 },
    { by: ME, count: 1 },
  ]);
  assert.deepEqual(claimCounts([]), []);
});

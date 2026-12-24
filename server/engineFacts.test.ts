/** Run: npx tsx --test server/engineFacts.test.ts — crm_* rows → the engine's LeadFacts and its crm_engine_leads row. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate } from "../src/lib/engine/evaluate.js";
import type { CloseCopy } from "../src/types.js";
import { buildFacts, dialablePhone, engineLeadRow, funnelEntries, lastAnsweredCloseCall, webinarRegistered, type CachedLead, type LeadRows } from "./engineFacts.js";

const NOW = Date.UTC(2026, 11, 24, 15, 0, 0);
const iso = (t: number) => new Date(t).toISOString();
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const close = (over: Partial<CloseCopy> = {}): CloseCopy => ({
  id: "lead_closeDana",
  source: "",
  campaignName: "",
  skCampaignName: "",
  funnelsEntered: "",
  currentFunnel: "",
  tags: "",
  webinarPipeline: "",
  webinarDate: "",
  currentWebinar: "",
  status: "Potential",
  deals: [],
  ...over,
});

const rows = (over: Partial<LeadRows> = {}, lead: Partial<NonNullable<LeadRows["lead"]>> = {}): LeadRows => ({
  leadId: "close-lead_closeDana",
  lead: { createdAt: iso(NOW - HOUR), status: "Potential", close: close(), ...lead },
  contacts: [{ id: "c1", phone: "(212) 555-0123" }],
  sets: [],
  answeredCalls: [],
  ...over,
});
const seen = (over: Partial<CachedLead> = {}): CachedLead => ({ evaluated_at: iso(NOW - HOUR), webinar_joined_at: null, connected_at: null, claimed_by: null, ...over });

test("a plain lead: Close's raw Source, Campaign Name and funnels, the first callable phone", () => {
  const { facts, phoneState, firstLook } = buildFacts(
    rows({}, { close: close({ source: "Organic", campaignName: "ORGANIC // All Stages", funnelsEntered: "organic:all-stages | lead-magnet:offer-playbook", currentFunnel: "L&S Organic" }) }),
    null,
    NOW,
  );
  assert.equal(firstLook, true);
  assert.equal(facts.createdAt, NOW - HOUR);
  assert.equal(facts.source, "Organic");
  assert.equal(facts.campaignName, "ORGANIC // All Stages");
  assert.deepEqual(facts.funnelsEntered, [{ name: "organic:all-stages", at: null }, { name: "lead-magnet:offer-playbook", at: null }]);
  assert.equal(facts.currentFunnel, "L&S Organic");
  assert.equal(facts.phone10, "2125550123");
  assert.equal(phoneState, "ok");
  assert.deepEqual(facts.returns, []);
});

test("no Close copy: Source falls back to the CRM's sourceDetail and Campaign Name to the lead's", () => {
  const { facts } = buildFacts(rows({}, { close: undefined, sourceDetail: "Referral", campaignName: "7FRT // Paid" }), null, NOW);
  assert.equal(facts.source, "Referral");
  assert.equal(facts.campaignName, "7FRT // Paid");
  assert.deepEqual(facts.funnelsEntered, []);
});

test("SK - Campaign Name stands in when Campaign Name is blank", () => {
  const { facts } = buildFacts(rows({}, { close: close({ skCampaignName: "PAID // Beginners // Bizop" }) }), null, NOW);
  assert.equal(facts.campaignName, "PAID // Beginners // Bizop");
});

test("Funnels Entered: ' | '-separated, multi-value lists too, blanks dropped", () => {
  assert.deepEqual(funnelEntries("a | b ||  c "), [{ name: "a", at: null }, { name: "b", at: null }, { name: "c", at: null }]);
  assert.deepEqual(funnelEntries(["a | b", "c"]).map((e) => e.name), ["a", "b", "c"]);
  assert.deepEqual(funnelEntries(""), []);
});

test("phones: the first callable one wins; otherwise the first phone's reason; none at all = no_phone", () => {
  assert.deepEqual(dialablePhone([{ phone: "+44 20 7946 0958" }, { phone: "212-555-0187" }]), { phone10: "2125550187", state: "ok", reason: null });
  const abroad = dialablePhone([{ phone: "+44 20 7946 0958" }, { phone: "800-555-0100" }]);
  assert.equal(abroad.state, "outside_region");
  assert.equal(abroad.reason, "This number is outside the US and Canada. The dialer only calls numbers there.");
  assert.deepEqual(dialablePhone([{ phone: "" }]), { phone10: null, state: "no_phone", reason: "There's no phone number on file." });
  assert.equal(dialablePhone([]).state, "no_phone");
});

test("sets: CRM statuses kept, bad rows dropped, Triage Completed triages the sets booked before it", () => {
  const { facts } = buildFacts(
    rows(
      {
        sets: [
          { id: "s1", status: "Demo Booked", bookedVia: "calendly", setAt: iso(NOW - 2 * HOUR), demoAt: iso(NOW + DAY) },
          { id: "s2", status: "Demo Booked", bookedVia: "calendly", setAt: iso(NOW - 10 * 60_000), demoAt: iso(NOW + 2 * DAY) },
          { id: "s3", status: "Booked" as never, setAt: iso(NOW), demoAt: iso(NOW) },
          { id: "s4", status: "No Show", setAt: "not a date", demoAt: iso(NOW) },
        ],
      },
      { preCallDisposition: "triage-completed", preCallDispositionAt: iso(NOW - HOUR) },
    ),
    null,
    NOW,
  );
  assert.deepEqual(facts.sets.map((s) => [s.id, s.triaged]), [["s1", true], ["s2", false]]);
});

test("claims: claimant, until, and the tag time (else until minus the 48h hold)", () => {
  const tagged = buildFacts(rows({}, { nurtureClaimedBy: "Harry Mundi", nurtureClaimedUntil: iso(NOW + HOUR), nurtureTaggedAt: iso(NOW - HOUR) }), null, NOW);
  assert.deepEqual(tagged.facts.claim, { by: "Harry Mundi", at: NOW - HOUR, until: NOW + HOUR });
  const untagged = buildFacts(rows({}, { nurtureClaimedBy: "Harry Mundi", nurtureClaimedUntil: iso(NOW + HOUR) }), null, NOW);
  assert.equal(untagged.facts.claim?.at, NOW + HOUR - 48 * HOUR);
  assert.equal(buildFacts(rows({}, { nurtureClaimedBy: "" }), null, NOW).facts.claim, null);
});

test("exits: DNC, the CRM status, and a lead deleted from the CRM is gone", () => {
  assert.equal(buildFacts(rows({}, { dnc: true }), null, NOW).facts.dnc, true);
  assert.equal(buildFacts(rows({}, { status: "Bad Fit" }), null, NOW).facts.exitStatus, "Bad Fit");
  const gone = buildFacts(rows({ lead: null }), seen(), NOW).facts;
  assert.equal(gone.gone, true);
  assert.deepEqual(evaluate(gone, [{ listId: "stl" }], NOW).exit, [{ listId: "stl", reason: "gone" }]);
});

test("connections: every answered call the CRM has, plus the saved connected_at (the Close history pull)", () => {
  const { facts } = buildFacts(rows({ answeredCalls: [iso(NOW - 3 * HOUR), null, "junk"] }), seen({ connected_at: iso(NOW - 2 * HOUR) }), NOW);
  assert.deepEqual(facts.connections.sort(), [NOW - 3 * HOUR, NOW - 2 * HOUR]);
});

test("webinar J, first look (go-live, §4.5): the Webinar Date, else date_created; a Webinar Date still ahead isn't used", () => {
  const reg = (webinarDate: string) => rows({}, { createdAt: iso(NOW - 5 * DAY), close: close({ webinarPipeline: "🎟️ | Registered", webinarDate }) });
  assert.equal(buildFacts(reg(iso(NOW - 2 * DAY)), null, NOW).facts.webinarJoinedAt, NOW - 2 * DAY);
  assert.equal(buildFacts(reg(""), null, NOW).facts.webinarJoinedAt, NOW - 5 * DAY);
  assert.equal(buildFacts(reg(iso(NOW + DAY)), null, NOW).facts.webinarJoinedAt, NOW - 5 * DAY);
});

test("webinar J, later looks: the saved J stays; a registration first seen after a look WITH the Close copy joins now", () => {
  const reg = rows({}, { close: close({ webinarPipeline: "🎫 | VIP Registered", webinarDate: iso(NOW - 2 * DAY) }) });
  assert.equal(buildFacts(reg, seen({ webinar_joined_at: iso(NOW - 3 * DAY), close_seen_at: iso(NOW - 4 * DAY) }), NOW).facts.webinarJoinedAt, NOW - 3 * DAY);
  assert.equal(buildFacts(reg, seen({ close_seen_at: iso(NOW - DAY) }), NOW).facts.webinarJoinedAt, NOW);
  assert.equal(buildFacts(rows(), seen({ close_seen_at: iso(NOW - DAY) }), NOW).facts.webinarJoinedAt, null);
});

test("B1: a lead evaluated before its Close copy existed is read from history when the copy lands (no mass Urgent)", () => {
  // Evaluated once with no copy: close_seen_at stays null.
  const before = buildFacts(rows({}, { createdAt: iso(NOW - 20 * DAY), close: undefined }), null, NOW - DAY);
  assert.equal(before.closeSeenAt, null);
  // The copy lands: an old registration, Webinar Date 12 days ago.
  const reg = rows({}, { createdAt: iso(NOW - 20 * DAY), close: close({ webinarPipeline: "🎟️ | Registered", webinarDate: iso(NOW - 12 * DAY) }) });
  const after = buildFacts(reg, seen({ close_seen_at: null }), NOW);
  assert.equal(after.facts.webinarJoinedAt, NOW - 12 * DAY);
  assert.equal(after.closeSeenAt, NOW);
  assert.deepEqual(evaluate(after.facts, [], NOW).target.map((h) => h.listId), ["organic7"]);
});

test("close_seen_at: set at the first evaluation that has the copy, then kept", () => {
  assert.equal(buildFacts(rows(), null, NOW).closeSeenAt, NOW);
  assert.equal(buildFacts(rows(), seen({ close_seen_at: iso(NOW - DAY) }), NOW).closeSeenAt, NOW - DAY);
});

test("an attendee counts as registered (Opt-In/NS includes attendees until Phase 2, §8.15)", () => {
  assert.equal(webinarRegistered("🎥 | Attended"), true);
  assert.equal(webinarRegistered("💎 | VIP Attended"), true);
  assert.equal(webinarRegistered("🎟️ | Registered"), true);
  assert.equal(webinarRegistered(""), false);
  assert.equal(webinarRegistered(["🎟️ | Registered"]), true);
});

test("a bad createdAt counts as long ago: never a fresh Urgent lead", () => {
  const { facts } = buildFacts(rows({}, { createdAt: "soon" }), null, NOW);
  assert.equal(facts.createdAt, 0);
  assert.deepEqual(evaluate(facts, [], NOW).target, []);
});

test("the crm_engine_leads row: what the rules worked out, the phone, and when to look again", () => {
  const built = buildFacts(rows({ contacts: [{ phone: "+44 20 7946 0958" }] }, { close: close({ source: "Paid Ads" }) }), null, NOW);
  const evaluation = evaluate(built.facts, [], NOW);
  const row = engineLeadRow(built, evaluation, NOW);
  assert.equal(row.lead_id, "close-lead_closeDana");
  assert.equal(row.arrived_at, iso(NOW - HOUR));
  assert.equal(row.arrival_kind, "first");
  assert.equal(row.path, "standard");
  assert.equal(row.paid, true);
  assert.equal(row.label_source, "source");
  assert.equal(row.phone10, null);
  assert.equal(row.phone_state, "outside_region");
  assert.equal(row.evaluated_at, iso(NOW));
  assert.equal(row.next_due_at, iso(NOW - HOUR + DAY));
  assert.equal(row.live_booking, false);
});

test("Close call history: the latest answered call, by activity time", () => {
  assert.equal(
    lastAnsweredCloseCall([
      { disposition: "answered", activity_at: iso(NOW - DAY) },
      { disposition: "no-answer", activity_at: iso(NOW) },
      { disposition: "ANSWERED", date_created: iso(NOW - HOUR) },
      { disposition: "vm-answer", activity_at: iso(NOW) },
    ]),
    NOW - HOUR,
  );
  assert.equal(lastAnsweredCloseCall([{ disposition: "busy", activity_at: iso(NOW) }]), null);
});

test("a connection the dialer webhook saved (connected_at) takes the lead off every chain list, Urgent included; 7FRT stays", () => {
  const lead = rows({}, { createdAt: iso(NOW - 60_000), close: close({ campaignName: "7FRT // Paid" }) });
  const before = buildFacts(lead, seen({ evaluated_at: iso(NOW - 30_000) }), NOW);
  assert.ok(evaluate(before.facts, [], NOW).enter.some((e) => e.listId === "urgent"));
  const after = buildFacts(lead, seen({ evaluated_at: iso(NOW - 30_000), connected_at: iso(NOW - 10_000) }), NOW);
  const out = evaluate(after.facts, [{ listId: "urgent" }, { listId: "frt7" }], NOW);
  assert.deepEqual(out.exit.map((x) => [x.listId, x.reason]), [["urgent", "connected"]]);
  assert.deepEqual(out.enter, []);
});

test("a return the Close webhook saved (returned_at) is a dated return: A moves to it", () => {
  const lead = rows({}, { createdAt: iso(NOW - 20 * DAY) });
  const { facts } = buildFacts(lead, seen({ returned_at: iso(NOW - 60_000) }), NOW);
  assert.deepEqual(facts.returns, [NOW - 60_000]);
  const out = evaluate(facts, [], NOW);
  assert.equal(out.derived.arrivalKind, "return");
  assert.ok(out.enter.some((e) => e.listId === "urgent"));
});

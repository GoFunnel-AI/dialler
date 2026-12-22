/** Run: node --import tsx --test server/calendlyPlan.test.ts */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { Contact, Opportunity } from "../src/types.js";
import {
  crmPersonName,
  isCloserEvent,
  isSalesCall,
  newLead,
  newSet,
  pickContact,
  setAtTime,
  timelineEntry,
  toE164,
  type CalendlyEvent,
  type CalendlyInvitee,
} from "./calendlyPlan.js";

const event: CalendlyEvent = {
  uri: "https://api.calendly.com/scheduled_events/ev1",
  name: "Agency Systems Call [PAID]",
  status: "active",
  start_time: "2026-12-23T23:00:00.000000Z",
  updated_at: "2026-12-22T10:00:01.000000Z",
  event_memberships: [{ user_name: "Raff T." }],
};
const invitee: CalendlyInvitee = {
  uri: "https://api.calendly.com/scheduled_events/ev1/invitees/in1",
  name: "Dana Ortiz",
  email: "dana@example.com",
  status: "active",
  rescheduled: false,
  old_invitee: null,
  created_at: "2026-12-22T10:00:00.000000Z",
  text_reminder_number: null,
  questions_and_answers: [{ question: "Whats your phone number?", answer: "+1 312-555-0100" }],
  tracking: { utm_source: "ig" },
};

/** Every field of `want` has that value in `got`. */
function has(got: object, want: Record<string, unknown>) {
  const all = got as Record<string, unknown>;
  assert.deepEqual(Object.fromEntries(Object.keys(want).map((k) => [k, all[k]])), want);
}

describe("which events count", () => {
  it("takes sales calls, not test events or other meetings", () => {
    for (const n of ["*Agency Systems Call [ORG]", "Agency Systems Call [OBND]", "DM Setter // Instagram // Strategy Call", "Live Workshop - Agency Advisory Call", "*Agency Launch Call [NEW-ORG] 2"]) {
      assert.equal(isSalesCall(n), true, n);
    }
    for (const n of ["ZZ TEST - Agency Systems Call [ORG]", "Check-in Call ", "Onboarding Call", "Team Call", "Interview with Ana", "1-1 w/ Cameron"]) {
      assert.equal(isSalesCall(n), false, n);
    }
  });
  it("a closer's own event is the solo DM Setter one", () => {
    const name = "DM Setter // Instagram // Strategy Call";
    assert.equal(isCloserEvent({ name, active: true, pooling_type: null }), true);
    assert.equal(isCloserEvent({ name: `ZZ TEST - ${name}`, active: true, pooling_type: "round_robin" }), false);
    assert.equal(isCloserEvent({ name: "Team Call", active: true, pooling_type: null }), false);
  });
});

describe("people", () => {
  it("phone numbers", () => {
    assert.equal(toE164("(312) 555-0100"), "+13125550100");
    assert.equal(toE164("1 312 555 0100"), "+13125550100");
    assert.equal(toE164("+44 7700 900123"), "+447700900123");
    assert.equal(toE164("07700 900123"), null);
    assert.equal(toE164(""), null);
  });
  it("Calendly names become CRM names", () => {
    assert.equal(crmPersonName("Raff T.", ["Raff Talbot", "Harry Mundi"]), "Raff Talbot");
    assert.equal(crmPersonName("Orlando Ncube", ["Orlando Ncubè"]), "Orlando Ncubè");
    assert.equal(crmPersonName("Harry Mundi", []), "Harry Mundi");
    assert.equal(crmPersonName("Raff T.", ["Raff Talbot", "Raff Tate"]), "Raff T.");
  });
  it("email and phone beat email, which beats phone; then the newest lead", () => {
    const c = (id: string, email: string, phone: string, leadCreatedAt: string) =>
      ({ id, leadId: `l-${id}`, name: "", title: "", email, phone, leadCreatedAt }) as Contact & { leadCreatedAt: string };
    const phone = c("phone", "", "(312) 555-0100", "2026-12-20");
    const old = c("old", "Dana@Example.com", "", "2026-01-01");
    const recent = c("recent", "dana@example.com", "", "2026-12-01");
    const both = c("both", "dana@example.com", "312-555-0100", "2025-01-01");
    assert.equal(pickContact([phone, old, recent, both], invitee.email, "3125550100")?.id, "both");
    assert.equal(pickContact([phone, old, recent], invitee.email, "3125550100")?.id, "recent");
    assert.equal(pickContact([phone], invitee.email, "3125550100")?.id, "phone");
    assert.equal(pickContact([c("x", "", "", "")], invitee.email, ""), null);
  });
});

describe("records", () => {
  const who = { leadId: "l1", contactId: "c1" };
  it("a page booking is Direct and unconfirmed; a setter's is confirmed; a moved one keeps the old set's facts", () => {
    has(newSet(event, invitee, who, {}), { id: "cal-in1", bookedVia: "calendly", confirmed: false, demoAt: "2026-12-23T23:00:00.000Z" });
    has(newSet(event, invitee, who, { via: "phoneSetter" }), { bookedVia: "phoneSetter", confirmed: true, confirmationStatus: "Confirmed" });
    const moved = { bookedVia: "dmSetter", note: "Wants pricing", value: 5, confidence: 60, confirmed: true } as Opportunity;
    has(newSet(event, invitee, who, { moved }), { bookedVia: "dmSetter", note: "Wants pricing", value: 5, confidence: 60, confirmed: true, status: "Demo Booked" });
  });
  it("the set keeps the closer Calendly gave the call to", () => {
    assert.equal(newSet(event, invitee, who, { closer: "Raff Talbot" }).closer, "Raff Talbot");
    assert.equal("closer" in newSet(event, invitee, who, { closer: "" }), false);
  });
  it("finds the set already at that time", () => {
    const set = { id: "o1", demoAt: "2026-12-23T23:00:00.000Z" } as Opportunity;
    assert.equal(setAtTime([set], event.start_time)?.id, "o1");
    assert.equal(setAtTime([set], "2026-12-23T23:30:00Z"), null);
  });
  it("a new person", () => {
    const { lead, contact } = newLead(event, invitee, "Raff Talbot");
    has(lead, { id: "cal-lead-in1", source: "instagram", channel: "paid", closer: "Raff Talbot" });
    has(contact, { leadId: "cal-lead-in1", email: "dana@example.com", phone: "+1 312-555-0100" });
  });
  it("an odd utm_source is just organic", () => {
    for (const utm_source of ["constructor", "__proto__", "newsletter", null]) {
      assert.equal(newLead(event, { ...invitee, tracking: { utm_source } }, "").lead.source, "organic");
    }
  });
  it("timeline lines", () => {
    assert.match(timelineEntry(event, invitee, who, "booked", "Raff Talbot").body ?? "", /^Booked in Calendly with Raff Talbot · Wed, Dec 23.* ET$/);
    assert.match(timelineEntry(event, { ...invitee, cancellation: { reason: " Sick " } }, who, "cancelled", "").body ?? "", /· "Sick"$/);
  });
});

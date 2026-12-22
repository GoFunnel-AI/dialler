import { describe, expect, it } from "vitest";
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

describe("which events count", () => {
  it("takes sales calls, not test events or other meetings", () => {
    for (const n of ["*Agency Systems Call [ORG]", "Agency Systems Call [OBND]", "DM Setter // Instagram // Strategy Call", "Live Workshop - Agency Advisory Call", "*Agency Launch Call [NEW-ORG] 2"]) {
      expect(isSalesCall(n), n).toBe(true);
    }
    for (const n of ["ZZ TEST - Agency Systems Call [ORG]", "Check-in Call ", "Onboarding Call", "Team Call", "Interview with Ana", "1-1 w/ Cameron"]) {
      expect(isSalesCall(n), n).toBe(false);
    }
  });
  it("a closer's own event is the solo DM Setter one", () => {
    const name = "DM Setter // Instagram // Strategy Call";
    expect(isCloserEvent({ name, active: true, pooling_type: null })).toBe(true);
    expect(isCloserEvent({ name: `ZZ TEST - ${name}`, active: true, pooling_type: "round_robin" })).toBe(false);
    expect(isCloserEvent({ name: "Team Call", active: true, pooling_type: null })).toBe(false);
  });
});

describe("people", () => {
  it("phone numbers", () => {
    expect(toE164("(312) 555-0100")).toBe("+13125550100");
    expect(toE164("1 312 555 0100")).toBe("+13125550100");
    expect(toE164("+44 7700 900123")).toBe("+447700900123");
    expect(toE164("07700 900123")).toBeNull();
    expect(toE164("")).toBeNull();
  });
  it("Calendly names become CRM names", () => {
    expect(crmPersonName("Raff T.", ["Raff Talbot", "Harry Mundi"])).toBe("Raff Talbot");
    expect(crmPersonName("Orlando Ncube", ["Orlando Ncubè"])).toBe("Orlando Ncubè");
    expect(crmPersonName("Harry Mundi", [])).toBe("Harry Mundi");
    expect(crmPersonName("Raff T.", ["Raff Talbot", "Raff Tate"])).toBe("Raff T.");
  });
  it("email and phone beat email, which beats phone; then the newest lead", () => {
    const c = (id: string, email: string, phone: string, leadCreatedAt: string) =>
      ({ id, leadId: `l-${id}`, name: "", title: "", email, phone, leadCreatedAt }) as Contact & { leadCreatedAt: string };
    const phone = c("phone", "", "(312) 555-0100", "2026-12-20");
    const old = c("old", "Dana@Example.com", "", "2026-01-01");
    const recent = c("recent", "dana@example.com", "", "2026-12-01");
    const both = c("both", "dana@example.com", "312-555-0100", "2025-01-01");
    expect(pickContact([phone, old, recent, both], invitee.email, "3125550100")?.id).toBe("both");
    expect(pickContact([phone, old, recent], invitee.email, "3125550100")?.id).toBe("recent");
    expect(pickContact([phone], invitee.email, "3125550100")?.id).toBe("phone");
    expect(pickContact([c("x", "", "", "")], invitee.email, "")).toBeNull();
  });
});

describe("records", () => {
  const who = { leadId: "l1", contactId: "c1" };
  it("a page booking is Direct and unconfirmed; a setter's is confirmed; a moved one keeps the old set's facts", () => {
    expect(newSet(event, invitee, who, {})).toMatchObject({ id: "cal-in1", bookedVia: "calendly", confirmed: false, demoAt: "2026-12-23T23:00:00.000Z" });
    expect(newSet(event, invitee, who, { via: "phoneSetter" })).toMatchObject({ bookedVia: "phoneSetter", confirmed: true, confirmationStatus: "Confirmed" });
    const moved = { bookedVia: "dmSetter", note: "Wants pricing", value: 5, confidence: 60, confirmed: true } as Opportunity;
    expect(newSet(event, invitee, who, { moved })).toMatchObject({ bookedVia: "dmSetter", note: "Wants pricing", value: 5, confidence: 60, confirmed: true, status: "Demo Booked" });
  });
  it("finds the set already at that time", () => {
    const set = { id: "o1", demoAt: "2026-12-23T23:00:00.000Z" } as Opportunity;
    expect(setAtTime([set], event.start_time)?.id).toBe("o1");
    expect(setAtTime([set], "2026-12-23T23:30:00Z")).toBeNull();
  });
  it("a new person", () => {
    const { lead, contact } = newLead(event, invitee, "Raff Talbot");
    expect(lead).toMatchObject({ id: "cal-lead-in1", source: "instagram", channel: "paid", closer: "Raff Talbot" });
    expect(contact).toMatchObject({ leadId: "cal-lead-in1", email: "dana@example.com", phone: "+1 312-555-0100" });
  });
  it("timeline lines", () => {
    expect(timelineEntry(event, invitee, who, "booked", "Raff Talbot").body).toMatch(/^Booked in Calendly with Raff Talbot · Wed, Dec 23.* ET$/);
    expect(timelineEntry(event, { ...invitee, cancellation: { reason: " Sick " } }, who, "cancelled", "").body).toMatch(/· "Sick"$/);
  });
});

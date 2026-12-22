import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_DETAIL, bookedViaLabel, bookingPillTone, bookingType, leadDetail } from "./labels";
import type { Lead } from "../types";

const lead = (over: Partial<Lead>) =>
  ({ id: "gf-lead-1", source: "facebook", channel: "paid", funnelType: "offer", leadMagnet: false, ...over }) as Lead;

test("Detail never makes up a funnel: a lead from the dialer shows the lists it came in on", () => {
  assert.equal(leadDetail(lead({ sourceDetail: "Fresh Leads, Callbacks" })), "Fresh Leads, Callbacks");
  assert.equal(leadDetail(lead({})), NO_DETAIL);
  assert.equal(leadDetail(lead({ id: "another-id" })), NO_DETAIL);
});

test("Detail still names what the lead's own fields say", () => {
  assert.equal(leadDetail(lead({ funnelType: "resource", leadMagnet: true, sourceDetail: "Resource Opt-Ins" })), "Resource Opt-In");
  assert.equal(leadDetail(lead({ funnelType: "webinar", isWebinar: true })), "Webinar Funnel");
  assert.equal(leadDetail(lead({ source: "referral", sourceDetail: "Referral" })), "Client Referral");
  assert.equal(leadDetail(lead({ sourceDetail: "typeform" })), "Typeform");
});

test("phone and DM setter sets have their own names and share the Outbound colour", () => {
  assert.equal(bookingType({ bookedVia: "phoneSetter" }), "Outbound Phone Setter");
  assert.equal(bookingType({ bookedVia: "dmSetter" }), "Outbound DM Setter");
  assert.equal(bookingPillTone("Outbound Phone Setter"), bookingPillTone("Outbound DM Setter"));
  assert.equal(bookedViaLabel("phoneSetter"), "Outbound Phone Setter");
});

test("older sets saved as outbound came from the DM setter option; the other types read as before", () => {
  assert.equal(bookingType({ bookedVia: "outbound" }), "Outbound DM Setter");
  assert.equal(bookedViaLabel("outbound"), "Outbound DM Setter");
  assert.equal(bookingType({ bookedVia: "direct" }), "Direct");
  assert.equal(bookingType({ bookedVia: "calendly" }), "Direct");
  assert.equal(bookingType({ bookedVia: "setter" }), "Triage");
  assert.equal(bookingType({}), "Triage");
  assert.equal(bookedViaLabel("setter"), "Setter");
  assert.equal(bookedViaLabel("calendly"), "Calendly");
});

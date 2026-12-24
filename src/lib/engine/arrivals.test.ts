/** Run: npx tsx --test src/lib/engine/arrivals.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { arrivalsOf, isWebinarRegistration, latestArrival, pathOf } from "./arrivals.js";
import type { LeadFacts } from "./facts.js";
import { day, hr, lead, min, set, T0 } from "./testkit.js";

const kinds = (f: LeadFacts) => arrivalsOf(f).map((a) => a.kind);
const path = (f: LeadFacts, calendar: string | null = null) => pathOf(arrivalsOf(f), f, calendar);
const A = (f: LeadFacts) => latestArrival(arrivalsOf(f)).at;

test("a new lead: one arrival at date_created, standard path", () => {
  const f = lead();
  assert.deepEqual(kinds(f), ["first"]);
  assert.equal(A(f), T0);
  assert.equal(path(f), "standard");
});

test("a Close lead.created matched to the lead is a return", () => {
  const f = lead({ returns: [T0 + day(40)] });
  assert.deepEqual(kinds(f), ["first", "return"]);
  assert.equal(A(f), T0 + day(40));
});

test("a Funnels Entered entry is a return only when dated more than 30 minutes after the arrival before it", () => {
  const at = (t: number) => lead({ funnelsEntered: [{ name: "webinar:evergreen", at: t }] });
  assert.deepEqual(kinds(at(T0 + min(30) - 1)), ["first"]);
  assert.deepEqual(kinds(at(T0 + min(30))), ["first"]);
  assert.deepEqual(kinds(at(T0 + min(30) + 1)), ["first", "return"]);
  assert.deepEqual(kinds(lead({ funnelsEntered: [{ name: "x", at: null }] })), ["first"]);
  assert.deepEqual(kinds(lead({ funnelsEntered: [{ name: "x", at: T0 - day(1) }] })), ["first"]);
  // The form a self-booker filled minutes before booking is part of the booking, not a return of its own.
  const f = lead({ webinarJoinedAt: T0, sets: [set({ bookedVia: "calendly", setAt: T0 + day(1) })], funnelsEntered: [{ name: "booking", at: T0 + day(1) - min(5) }] });
  assert.deepEqual(kinds(f), ["first", "webinar", "self_booking"]);
});

test("self-bookings: Calendly sync and Book Them In are arrivals at setAt; setter and Close-only bookings are not (§8.8)", () => {
  for (const via of ["calendly", "direct"]) {
    const f = lead({ sets: [set({ bookedVia: via, setAt: T0 + day(2) })] });
    assert.deepEqual(kinds(f), ["first", "self_booking"], via);
    assert.equal(A(f), T0 + day(2));
    assert.equal(path(f), "direct");
  }
  for (const via of ["setter", "phoneSetter", null, undefined]) {
    const f = lead({ sets: [set({ bookedVia: via, setAt: T0 + day(2) })] });
    assert.deepEqual(kinds(f), ["first"], String(via));
  }
  // A triaged self-booking is no longer an arrival.
  assert.deepEqual(kinds(lead({ sets: [set({ bookedVia: "calendly", triaged: true, setAt: T0 + day(2) })] })), ["first"]);
});

test("a Calendly booking made at the same moment the lead is created is the latest arrival", () => {
  const f = lead({ sets: [set({ bookedVia: "calendly", setAt: T0 })] });
  assert.equal(latestArrival(arrivalsOf(f)).kind, "self_booking");
  assert.equal(path(f), "direct");
});

test("webinar registration: an arrival at J, webinar path", () => {
  const f = lead({ createdAt: T0 - day(20), webinarJoinedAt: T0 });
  assert.deepEqual(kinds(f), ["first", "webinar"]);
  assert.equal(A(f), T0);
  assert.equal(path(f), "webinar");
  for (const v of ["Registered", "VIP Registered", " vip registered "]) assert.equal(isWebinarRegistration(v), true, v);
  for (const v of ["Attended", "", null]) assert.equal(isWebinarRegistration(v), false, String(v));
});

test("webinar self-booker (§8.14 default): an untriaged self-booking whose previous arrival was a webinar registration", () => {
  const f = lead({ webinarJoinedAt: T0, sets: [set({ bookedVia: "calendly", setAt: T0 + day(1), calendar: "Agency Systems Call" })] });
  assert.equal(path(f), "webinar_direct");
  // Once the webinar calendar is identified, the calendar decides.
  assert.equal(path(f, "Webinar VIP Call"), "direct");
  const onCal = lead({ sets: [set({ bookedVia: "calendly", setAt: T0 + day(1), calendar: "Webinar VIP Call" })] });
  assert.equal(path(onCal), "direct");
  assert.equal(path(onCal, "Webinar VIP Call"), "webinar_direct");
});

test("path follows the latest arrival: webinar registration, then a later opt-in return → opt-in path", () => {
  const f = lead({ source: null, webinarJoinedAt: T0, returns: [T0 + day(3)], funnelsEntered: [{ name: "lead-magnet:Agency Roadmap", at: T0 + day(3) }] });
  assert.equal(latestArrival(arrivalsOf(f)).kind, "return");
  assert.equal(path(f), "optin");
});

test("path follows the latest arrival: opt-in, then a later webinar registration → webinar path", () => {
  const f = lead({ source: "Lead Magnet", webinarJoinedAt: T0 + day(5) });
  assert.equal(path(f), "webinar");
  assert.equal(A(f), T0 + day(5));
});

test("a return after a webinar self-booking makes the path the return's", () => {
  const f = lead({ webinarJoinedAt: T0, sets: [set({ bookedVia: "calendly", setAt: T0 + hr(2) })], returns: [T0 + day(2)] });
  assert.equal(path(f), "standard");
});

test("Close's webinar pipeline choices carry an emoji prefix and still count as a registration", () => {
  assert.equal(isWebinarRegistration("🎟️ | Registered"), true);
  assert.equal(isWebinarRegistration("🎫 | VIP Registered"), true);
  assert.equal(isWebinarRegistration("🎥 | Attended"), false);
  assert.equal(isWebinarRegistration(""), false);
});

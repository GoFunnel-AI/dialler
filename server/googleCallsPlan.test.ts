import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { couldBeCall, isTeammate, leadInTitle, outsideGuests, parseCalendars, type GoogleEvent } from "./googleCallsPlan";

const call: GoogleEvent = {
  id: "e1",
  status: "confirmed",
  summary: "Dana x Harry",
  eventType: "default",
  start: { dateTime: "2026-12-23T11:00:00-05:00" },
  end: { dateTime: "2026-12-23T12:00:00-05:00" },
};

describe("Google Calendar calls", () => {
  it("finds the lead in the titles the team writes", () => {
    const cases: [string, string][] = [
      ["Dana x Harry", "Dana"],
      ["Dana X Harry", "Dana"],
      ["Dana Ortiz & Harry Mundi", "Dana Ortiz"],
      ["Harry Mundi & Dana Ortiz", "Dana Ortiz"],
      ["Dana Ortiz and Harry Mundi", "Dana Ortiz"],
      ["Harry Weekly 1-1", ""],
      ["Sales Team | Quarter review", ""],
      ["Cameron x Harry weekly", ""],
      ["Dentist", ""],
      ["Alex Fox", ""],
    ];
    for (const [title, lead] of cases) assert.equal(leadInTitle(title, "Harry Mundi"), lead, title);
  });

  it("leaves out what can't be a hand-booked call", () => {
    assert.equal(couldBeCall(call), true);
    const no: Partial<GoogleEvent>[] = [
      { status: "cancelled" },
      { summary: "Canceled: Dana x Harry" },
      { eventType: "outOfOffice" },
      { visibility: "private" },
      { recurringEventId: "r1" },
      { start: {} },
      { end: { dateTime: "2026-12-23T19:00:00-05:00" } },
      { description: "Cancel: https://calendly.com/cancellations/abc" },
      { attendees: [{ email: "harry@example.com", self: true, responseStatus: "declined" }] },
    ];
    for (const change of no) assert.equal(couldBeCall({ ...call, ...change }), false, JSON.stringify(change));
  });

  it("tells teammates from leads", () => {
    const team = ["Cameron England", "Harry Mundi"];
    const inside = { ...call, attendees: [{ email: "cam@team.com" }] };
    assert.deepEqual(outsideGuests({ ...call, attendees: [{ email: "Dana@Ortiz.com" }, { email: "cam@team.com" }] }, ["team.com"]), ["dana@ortiz.com"]);
    assert.equal(isTeammate("Cameron", inside, [], team), true);
    assert.equal(isTeammate("Cameron England", call, [], team), true);
    assert.equal(isTeammate("Cameron", call, [], team), false); // nobody invited: may be a lead
    assert.equal(isTeammate("Dana", inside, [], team), false);
  });

  it("reads whose calendar is whose", () => {
    assert.deepEqual(parseCalendars("Harry Mundi=h@team.com, Sam Lee = s@team.com,, bad"), [
      { closer: "Harry Mundi", calendarId: "h@team.com" },
      { closer: "Sam Lee", calendarId: "s@team.com" },
    ]);
  });
});

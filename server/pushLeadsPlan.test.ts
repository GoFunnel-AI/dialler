/** Run: node --import tsx --test server/pushLeadsPlan.test.ts */

import { test } from "node:test";
import assert from "node:assert/strict";
import { afterFailure, madeInCrm, MAX_ATTEMPTS, personFor, planPush, readAddAnswer, type Candidate } from "./pushLeadsPlan.js";

function candidate(over: Partial<Candidate> = {}): Candidate {
  return {
    leadId: "lead_mabc12_x1y2z",
    lead: { name: "Dana Ortiz" },
    contacts: [{ name: "Dana Ortiz", email: "dana@ortizroofing.com", phone: "(512) 555-0111" }],
    fromDialer: false,
    row: null,
    ...over,
  };
}

test("a new CRM lead with a phone is sent once, as +1 and ten digits, with name and email", () => {
  const plan = planPush([candidate()]);
  assert.deepEqual(plan.wait, []);
  assert.deepEqual(plan.send, [
    {
      leadId: "lead_mabc12_x1y2z",
      phone10: "5125550111",
      person: { phone: "+15125550111", firstName: "Dana", lastName: "Ortiz", email: "dana@ortizroofing.com" },
      attempts: 0,
    },
  ]);
});

test("leads the dialer made are never sent: gf- ids, and leads the lead sync knows", () => {
  const plan = planPush([
    candidate({ leadId: "gf-lead-d0642357-e3fb-4dd0-b96f-feb3389e6ad8" }),
    candidate({ leadId: "gf-lead-tel-5125550112" }),
    candidate({ leadId: "lead_linked", fromDialer: true }),
  ]);
  assert.deepEqual(plan, { send: [], wait: [] });
  assert.equal(madeInCrm("gf-lead-x"), false);
  assert.equal(madeInCrm("lead_mabc12_x1y2z"), true);
});

test("a lead already decided about is not sent again; waiting and failed ones are looked at again", () => {
  const plan = planPush([
    candidate({ leadId: "a", row: { state: "sent", attempts: 0 } }),
    candidate({ leadId: "b", row: { state: "on_list", attempts: 0 } }),
    candidate({ leadId: "c", row: { state: "held", attempts: 0 } }),
    candidate({ leadId: "d", row: { state: "before", attempts: 0 } }),
    candidate({ leadId: "e", row: { state: "gave_up", attempts: 5 } }),
    candidate({ leadId: "f", row: { state: "waiting", attempts: 0 } }),
    candidate({ leadId: "g", row: { state: "failed", attempts: 2 } }),
  ]);
  assert.deepEqual(
    plan.send.map((s) => [s.leadId, s.attempts]),
    [
      ["f", 0],
      ["g", 2],
    ],
  );
});

test("Do Not Call and no usable phone wait (checked again next run) instead of going", () => {
  const plan = planPush([
    candidate({ leadId: "dnc", lead: { name: "Sam Reyes", dnc: true } }),
    candidate({ leadId: "none", contacts: [] }),
    candidate({ leadId: "blank", contacts: [{ name: "Leo Park", phone: "" }] }),
    candidate({ leadId: "short", contacts: [{ name: "Leo Park", phone: "555-0113" }] }),
    candidate({ leadId: "intl", contacts: [{ name: "Leo Park", phone: "+44 20 7946 0958" }] }),
  ]);
  assert.deepEqual(plan.send, []);
  assert.deepEqual(plan.wait, [
    { leadId: "dnc", reason: "dnc" },
    { leadId: "none", reason: "no_phone" },
    { leadId: "blank", reason: "no_phone" },
    { leadId: "short", reason: "no_phone" },
    { leadId: "intl", reason: "no_phone" },
  ]);
});

test("the first contact with a usable phone is used; 1-prefixed numbers are fine", () => {
  const plan = planPush([
    candidate({
      contacts: [
        { name: "Front Desk", phone: "" },
        { name: "Dana Ortiz", phone: "+1 512-555-0114" },
      ],
    }),
  ]);
  assert.equal(plan.send[0]?.phone10, "5125550114");
  assert.equal(plan.send[0]?.person.firstName, "Dana");
});

test("personFor: the lead's name when the contact has none; a bad email is left out", () => {
  assert.deepEqual(personFor({ name: "  Ortiz   Roofing  LLC " }, { name: "", email: "not-an-email" }, "5125550115"), {
    phone: "+15125550115",
    firstName: "Ortiz",
    lastName: "Roofing LLC",
  });
  assert.deepEqual(personFor({}, { name: 42, email: null }, "5125550116"), { phone: "+15125550116" });
  assert.deepEqual(personFor({ name: "Cher" }, {}, "5125550117"), { phone: "+15125550117", firstName: "Cher" });
});

test("readAddAnswer: added, held back by the dialer, already on the list", () => {
  assert.deepEqual(readAddAnswer({ added: 1, alreadyInList: 0, suppressedContacts: [], rejected: [] }), { state: "sent", reason: null });
  assert.deepEqual(
    readAddAnswer({
      added: 0,
      alreadyInList: 0,
      suppressed: { doNotCall: 1 },
      suppressedContacts: [{ index: 0, phone: "+15125550118", reason: "do_not_call", message: "on the Do Not Call list" }],
      rejected: [],
    }),
    { state: "held", reason: "do_not_call" },
  );
  assert.deepEqual(readAddAnswer({ added: 0, alreadyInList: 0, suppressedContacts: [], rejected: [{ index: 0, reason: "no usable phone" }] }), {
    state: "held",
    reason: "no usable phone",
  });
  assert.deepEqual(readAddAnswer({ added: 0, alreadyInList: 1, suppressedContacts: [], rejected: [] }), {
    state: "on_list",
    reason: "already on the list",
  });
  assert.deepEqual(readAddAnswer({ added: 0 }), { state: "held", reason: "not added (no reason given)" });
  assert.deepEqual(readAddAnswer(null), { state: "held", reason: "not added (no reason given)" });
});

test("afterFailure: retried until the fifth failure, then given up", () => {
  assert.deepEqual(afterFailure(0), { state: "failed", attempts: 1 });
  assert.deepEqual(afterFailure(MAX_ATTEMPTS - 2), { state: "failed", attempts: MAX_ATTEMPTS - 1 });
  assert.deepEqual(afterFailure(MAX_ATTEMPTS - 1), { state: "gave_up", attempts: MAX_ATTEMPTS });
});

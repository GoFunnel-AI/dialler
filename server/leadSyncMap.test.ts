/** Run: node --import tsx --test server/leadSyncMap.test.ts */

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dialerChanges,
  formatPhone,
  newLeadCard,
  newRecords,
  planSync,
  readLeadPage,
  snapshotOf,
  sourceFields,
  type DialerLead,
  type SeenLead,
} from "./leadSyncMap.js";

const NOW = new Date("2026-12-22T15:00:00.000Z");
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000).toISOString();

function dialerLead(over: Partial<DialerLead> = {}): DialerLead {
  return {
    id: "d-1",
    name: "Dana Ortiz",
    phone: "+12125550101",
    email: "dana@ortizroofing.com",
    createdAt: minutesAgo(1),
    lists: ["Fresh Leads"],
    campaigns: ["Speed To Lead"],
    ...over,
  };
}

test("reads the dialer's lead page and skips rows it can't use", () => {
  const page = readLeadPage({
    order: "newest first",
    morePages: true,
    leads: [
      {
        id: "d-1",
        name: " Dana Ortiz ",
        phone: "+12125550101",
        email: null,
        createdAt: "2026-12-22T14:59:00.000Z",
        stage: "New Contact",
        dialer: [
          { list: "Fresh Leads", campaign: "Speed To Lead" },
          { list: "Fresh Leads", campaign: "Speed To Lead" },
          { list: "Callbacks", campaign: null },
        ],
      },
      { id: "d-2", name: null, phone: "+12125550102", email: null, createdAt: "not a time", dialer: [] },
      { name: "No id", createdAt: "2026-12-22T14:00:00.000Z" },
    ],
  });
  assert.equal(page.morePages, true);
  assert.deepEqual(page.leads, [
    {
      id: "d-1",
      name: "Dana Ortiz",
      phone: "+12125550101",
      email: null,
      createdAt: "2026-12-22T14:59:00.000Z",
      lists: ["Fresh Leads", "Callbacks"],
      campaigns: ["Speed To Lead"],
    },
  ]);
  assert.deepEqual(readLeadPage(null), { leads: [], morePages: false });
});

test("phones are written the CRM's way", () => {
  assert.equal(formatPhone("+12125550101"), "(212) 555-0101");
  assert.equal(formatPhone("2125550101"), "(212) 555-0101");
  assert.equal(formatPhone("+44 7700 900412"), "+44 7700 900412");
});

test("a new lead: dialer fields filled, team fields empty, lands in Urgent Dials / Speed To Lead by createdAt", () => {
  const { lead, contact } = newRecords(dialerLead({ id: "abc" }));
  assert.equal(lead.id, "gf-lead-abc");
  assert.equal(lead.name, "Dana Ortiz");
  assert.equal(lead.status, "Potential");
  assert.equal(lead.owner, "");
  assert.equal(lead.setter, "");
  assert.equal(lead.closer, "");
  assert.deepEqual(lead.files, []);
  assert.equal(lead.createdAt, minutesAgo(1));
  assert.equal(lead.sourceDetail, "Fresh Leads");
  assert.equal(lead.campaignName, "Speed To Lead");
  assert.deepEqual(contact, {
    id: "gf-contact-abc",
    leadId: "gf-lead-abc",
    name: "Dana Ortiz",
    email: "dana@ortizroofing.com",
    phone: "(212) 555-0101",
    title: "",
  });
});

test("a lead with no name is named after its number", () => {
  const { lead, contact } = newRecords(dialerLead({ name: null, email: null, lists: [], campaigns: [] }));
  assert.equal(lead.name, "(212) 555-0101");
  assert.equal(contact.email, "");
  assert.equal("sourceDetail" in lead, false);
});

test("source comes from the dial list names", () => {
  assert.deepEqual(sourceFields(["Resource Opt-Ins"], ["Speed To Lead"]), {
    source: "facebook",
    channel: "paid",
    funnelType: "resource",
    leadMagnet: true,
    isWebinar: false,
    sourceDetail: "Resource Opt-Ins",
    campaignName: "Speed To Lead",
  });
  const webinar = sourceFields(["Webinar Registrants"], []);
  assert.equal(webinar.funnelType, "webinar");
  assert.equal(webinar.isWebinar, true);
  assert.equal(webinar.leadMagnet, false);
  const organic = sourceFields(["Organic Leads"], []);
  assert.equal(organic.channel, "organic");
  assert.equal(organic.source, "organic");
  assert.equal(sourceFields([], []).funnelType, "offer");
});

test("card: only a lead that came in within 10 minutes; opt-in for a resource lead", () => {
  const fresh = newRecords(dialerLead({ createdAt: minutesAgo(2) })).lead;
  assert.deepEqual(newLeadCard(fresh, "d-1", NOW), {
    id: "gf-ntf-new-lead-d-1",
    kind: "new-lead",
    at: NOW.toISOString(),
    leadId: "gf-lead-d-1",
    title: "New Offer Lead: Dana Ortiz",
  });
  const optIn = newRecords(dialerLead({ createdAt: minutesAgo(2), lists: ["Resource Opt-Ins"] })).lead;
  assert.equal(newLeadCard(optIn, "d-1", NOW)?.kind, "new-opt-in");
  assert.equal(newLeadCard(optIn, "d-1", NOW)?.id, "gf-ntf-new-opt-in-d-1");
  assert.equal(newLeadCard(optIn, "d-1", NOW)?.title, "New Resource Opt-In: Dana Ortiz");
  assert.equal(newLeadCard(newRecords(dialerLead({ createdAt: minutesAgo(11) })).lead, "d-1", NOW), null);
});

test("later runs: only what the dialer changed, never empty values", () => {
  const before = snapshotOf(dialerLead());
  assert.deepEqual(dialerChanges(before, before), { lead: {}, contact: {} });
  // The dialer renamed them and lost the email: the name follows, the email stays.
  assert.deepEqual(dialerChanges(before, { ...before, name: "Dana Ortiz-Reyes", email: null }), {
    lead: { name: "Dana Ortiz-Reyes" },
    contact: { name: "Dana Ortiz-Reyes" },
  });
  // Moving to another list later doesn't change where they came in.
  assert.deepEqual(dialerChanges(before, { ...before, lists: ["Callbacks"] }), { lead: {}, contact: {} });
  // First seen before the dialer put them on a list: the first lists set the source.
  const listless = { ...before, lists: [], campaigns: [] };
  const changes = dialerChanges(listless, { ...before, lists: ["Resource Opt-Ins"] });
  assert.equal(changes.lead.funnelType, "resource");
  assert.equal(changes.lead.sourceDetail, "Resource Opt-Ins");
  assert.equal("status" in changes.lead, false);
});

test("first run: leads added, no cards", () => {
  const plan = planSync({ leads: [dialerLead()], seen: new Map(), phoneOwners: new Map(), cards: false, now: NOW });
  assert.equal(plan.leads.length, 1);
  assert.equal(plan.contacts.length, 1);
  assert.equal(plan.cards.length, 0);
  assert.equal(plan.seen.length, 1);
});

test("first seen and recent: a card; first seen but old: no card", () => {
  const plan = planSync({
    leads: [dialerLead({ id: "new" }), dialerLead({ id: "old", phone: "+12125550102", createdAt: minutesAgo(30) })],
    seen: new Map(),
    phoneOwners: new Map(),
    cards: true,
    now: NOW,
  });
  assert.equal(plan.leads.length, 2);
  assert.deepEqual(
    plan.cards.map((c) => c.id),
    ["gf-ntf-new-lead-new"],
  );
});

test("a second run with nothing new in the dialer plans nothing", () => {
  const d = dialerLead();
  const seen = new Map<string, SeenLead>([[d.id, { leadId: "gf-lead-d-1", synced: snapshotOf(d) }]]);
  const plan = planSync({ leads: [d], seen, phoneOwners: new Map([["2125550101", "gf-lead-d-1"]]), cards: true, now: NOW });
  assert.deepEqual(plan, { leads: [], contacts: [], cards: [], leadChanges: [], contactChanges: [], seen: [], duplicates: [] });
});

test("a seen lead never comes back as new (an admin deleted it) and gets no second card", () => {
  const d = dialerLead({ name: "Dana O." });
  const seen = new Map<string, SeenLead>([[d.id, { leadId: "gf-lead-d-1", synced: snapshotOf(dialerLead()) }]]);
  const plan = planSync({ leads: [d], seen, phoneOwners: new Map(), cards: true, now: NOW });
  assert.equal(plan.leads.length, 0);
  assert.equal(plan.cards.length, 0);
  assert.deepEqual(plan.leadChanges, [{ id: "gf-lead-d-1", changes: { name: "Dana O." } }]);
  assert.deepEqual(plan.contactChanges, [{ id: "gf-contact-d-1", changes: { name: "Dana O." } }]);
});

test("same phone on two dialer leads: one CRM lead, the older one", () => {
  const older = dialerLead({ id: "first", createdAt: minutesAgo(3) });
  const newer = dialerLead({ id: "second", name: "Dana Ortiz", createdAt: minutesAgo(1) });
  const plan = planSync({ leads: [newer, older], seen: new Map(), phoneOwners: new Map(), cards: true, now: NOW });
  assert.deepEqual(
    plan.leads.map((l) => l.id),
    ["gf-lead-first"],
  );
  assert.deepEqual(plan.duplicates, [{ dialerLeadId: "second", leadId: "gf-lead-first" }]);
  assert.equal(plan.cards.length, 1);
});

test("phone already on a CRM lead: linked to it, nothing added, and its details don't overwrite that lead", () => {
  const d = dialerLead({ id: "again" });
  const owners = new Map([["2125550101", "lead-made-in-crm"]]);
  const plan = planSync({ leads: [d], seen: new Map(), phoneOwners: owners, cards: true, now: NOW });
  assert.equal(plan.leads.length, 0);
  assert.equal(plan.cards.length, 0);
  assert.deepEqual(plan.duplicates, [{ dialerLeadId: "again", leadId: "lead-made-in-crm" }]);

  const seen = new Map<string, SeenLead>([["again", { leadId: "lead-made-in-crm", synced: snapshotOf(d) }]]);
  const later = planSync({ leads: [{ ...d, name: "Someone Else" }], seen, phoneOwners: owners, cards: true, now: NOW });
  assert.equal(later.leadChanges.length, 0);
  assert.equal(later.contactChanges.length, 0);
  assert.equal(later.seen.length, 1);
});

/**
 * Brings Calendly's sales calls into the CRM: new bookings, cancellations and
 * moved calls. Runs every minute (api/sync/calendly.ts) and only reads from
 * Calendly.
 *
 * It lists the organization's events from yesterday to 60 days ahead and
 * handles the ones that changed since the last run. A booking becomes a set
 * `cal-<invitee id>` on the lead with that email or phone (a new lead if
 * nobody matches), unless the lead already has a set at that time. A set the
 * team has already closed (won, no show…) is never changed.
 */

import type postgres from "postgres";
import type { Contact, Opportunity } from "../src/types.js";
import { calendly, calendlyAll, crmNames } from "./calendly.js";
import {
  calendlyId,
  crmPersonName,
  inviteePhone,
  isSalesCall,
  newLead,
  newSet,
  pickContact,
  setAtTime,
  timelineEntry,
  type CalendlyEvent,
  type CalendlyInvitee,
} from "./calendlyPlan.js";
import { crmDb } from "./crmDb.js";
import { HttpError } from "./http.js";

/** Changed events read per run; the rest wait for the next one. */
const MAX_PER_RUN = 60;
const DAY_MS = 24 * 3600_000;

type Tx = postgres.TransactionSql;
type Outcome = "booked" | "alreadyInCrm" | "newLead" | "cancelled" | "moved" | "nothing";

async function insertNew(tx: Tx, table: string, record: { id: string }): Promise<void> {
  await tx`
    insert into ${tx(table)} (id, data, writer) values (${record.id}, ${tx.json(record as never)}, 'server')
    on conflict (id) do nothing
  `;
}

async function patch(tx: Tx, table: string, id: string, fields: object): Promise<void> {
  await tx`update ${tx(table)} set data = data || ${tx.json(fields as never)}, writer = 'server' where id = ${id}`;
}

/** The call is on the calendar of whoever Calendly gave it to, even if the lead has another closer. */
async function setCloser(tx: Tx, id: string, closer: string): Promise<void> {
  if (!closer) return;
  await tx`
    update crm_opportunities set data = data || ${tx.json({ closer })}, writer = 'server'
    where id = ${id} and data ->> 'closer' is distinct from ${closer}
  `;
}

async function readSets(tx: Tx, where: { id: string } | { leadId: string }): Promise<Opportunity[]> {
  const rows =
    "id" in where
      ? await tx<{ id: string; data: Opportunity }[]>`select id, data from crm_opportunities where id = ${where.id}`
      : await tx<{ id: string; data: Opportunity }[]>`select id, data from crm_opportunities where lead_id = ${where.leadId}`;
  return rows.map((r) => ({ ...r.data, id: r.id }));
}

async function saveInvitee(tx: Tx, event: CalendlyEvent, invitee: CalendlyInvitee, closer: string): Promise<Outcome> {
  const inviteeId = calendlyId(invitee.uri);
  const [known] = await tx<{ opp_id: string; lead_id: string }[]>`
    select opp_id, lead_id from crm_calendly_bookings where invitee_id = ${inviteeId}
  `;
  const cancelled = invitee.status === "canceled" || event.status === "canceled";
  if (known && !cancelled) {
    await setCloser(tx, known.opp_id, closer);
    return "nothing";
  }

  // Who it is: the lead this booking (or the one it replaces) is already on, the lead a setter booked, else email / phone.
  const [asked] = await tx<{ lead_id: string; booked_via: string }[]>`
    select lead_id, booked_via from crm_calendly_requests
    where invitee_id = ${inviteeId}
       or (state in ('sending', 'unknown') and lower(email) = lower(${invitee.email}) and start_time = ${event.start_time})
    order by (invitee_id = ${inviteeId}) desc nulls last, id desc limit 1
  `;
  const [before] = invitee.old_invitee
    ? await tx<{ opp_id: string; lead_id: string }[]>`
        select opp_id, lead_id from crm_calendly_bookings where invitee_id = ${calendlyId(invitee.old_invitee)}
      `
    : [];
  const knownLead = known?.lead_id ?? asked?.lead_id ?? before?.lead_id;
  const phone10 = inviteePhone(invitee).replace(/\D/g, "").slice(-10);
  const rows = await tx<{ id: string; data: Contact; lead_created: string | null }[]>`
    select c.id, c.data, l.data ->> 'createdAt' as lead_created
    from crm_contacts c join crm_leads l on l.id = c.lead_id
    where ${
      knownLead
        ? tx`c.lead_id = ${knownLead}`
        : tx`(lower(c.data ->> 'email') = lower(${invitee.email}) or (length(${phone10}::text) = 10 and c.phone10 = ${phone10}))`
    }
  `;
  const contacts = rows.map((r) => ({ ...r.data, id: r.id, leadCreatedAt: r.lead_created ?? "" }));
  const contact = pickContact(contacts, invitee.email, phone10) ?? (knownLead ? contacts[0] ?? null : null);
  const leadId = knownLead ?? contact?.leadId;
  const who = leadId ? { leadId, contactId: contact?.id ?? "" } : null;

  // Each set belongs to one booking: someone can cancel and book the same time
  // again, or book it twice. A set at this time that no booking has yet is this
  // one, even if the team already marked it cancelled or rescheduled.
  let set: Opportunity | null = null;
  if (known) {
    set = (await readSets(tx, { id: known.opp_id }))[0] ?? null;
  } else if (who) {
    const taken = await tx<{ opp_id: string }[]>`
      select opp_id from crm_calendly_bookings where lead_id = ${who.leadId} and invitee_id <> ${inviteeId}
    `;
    const free = (await readSets(tx, { leadId: who.leadId })).filter((o) => !taken.some((t) => t.opp_id === o.id));
    set = setAtTime(free.filter((o) => o.status === "Demo Booked"), event.start_time) ?? setAtTime(free, event.start_time);
  }

  const remember = (oppId: string, forLead: string) =>
    tx`
      insert into crm_calendly_bookings (invitee_id, opp_id, lead_id) values (${inviteeId}, ${oppId}, ${forLead})
      on conflict (invitee_id) do nothing
    `;
  if (cancelled) {
    await tx`update crm_calendly_requests set state = 'cancelled' where invitee_id = ${inviteeId}`;
    if (!who || !set) return "nothing";
    await remember(set.id, who.leadId);
    if (set.status !== "Demo Booked") return "nothing";
    await patch(tx, "crm_opportunities", set.id, { status: invitee.rescheduled ? "Rescheduled" : "Cancelled" });
    await insertNew(tx, "crm_activities", timelineEntry(event, invitee, who, invitee.rescheduled ? "moved" : "cancelled", closer));
    return invitee.rescheduled ? "moved" : "cancelled";
  }

  if (who && set) {
    await remember(set.id, who.leadId);
    await setCloser(tx, set.id, closer);
    return "alreadyInCrm";
  }

  let on = who;
  if (!on) {
    const made = newLead(event, invitee, closer);
    await insertNew(tx, "crm_leads", made.lead);
    await insertNew(tx, "crm_contacts", made.contact);
    on = { leadId: made.lead.id, contactId: made.contact.id };
  } else if (closer && !(await readSets(tx, { leadId: on.leadId })).some((o) => o.status === "Won")) {
    // The calendar shows the lead's closer, so it must be who has this call. A client who already bought keeps theirs.
    await patch(tx, "crm_leads", on.leadId, { closer });
  }
  const moved = before ? (await readSets(tx, { id: before.opp_id }))[0] : undefined;
  const made = newSet(event, invitee, on, { via: asked?.booked_via, moved, closer });
  await insertNew(tx, "crm_opportunities", made);
  await insertNew(tx, "crm_activities", timelineEntry(event, invitee, on, "booked", closer));
  await remember(made.id, on.leadId);
  return who ? "booked" : "newLead";
}

class DryRun extends Error {}

/** One run. `dry`: does everything, then undoes it, so an admin can see the numbers first. */
export async function syncCalendly(options: { dry?: boolean } = {}) {
  const me = await calendly<{ resource: { current_organization: string } }>("/users/me");
  const query = new URLSearchParams({
    organization: me.resource.current_organization,
    min_start_time: new Date(Date.now() - DAY_MS).toISOString(),
    max_start_time: new Date(Date.now() + 60 * DAY_MS).toISOString(),
    count: "100",
    sort: "start_time:asc",
  });
  const events = (await calendlyAll<CalendlyEvent>(`/scheduled_events?${query}`)).filter((e) => isSalesCall(e.name));

  const db = crmDb();
  const seen = new Map(
    (
      await db<{ event_id: string; version: string }[]>`
        select event_id, version from crm_calendly_events where event_id = any(${events.map((e) => calendlyId(e.uri))}::text[])
      `
    ).map((r) => [r.event_id, r.version]),
  );
  const version = (e: CalendlyEvent) => `${e.status} ${e.updated_at}`;
  const changed = events.filter((e) => seen.get(calendlyId(e.uri)) !== version(e));
  // Cancelled ones last, so a moved call finds the set it replaces before that set is closed.
  const batch = changed.sort((a, b) => Number(a.status === "canceled") - Number(b.status === "canceled")).slice(0, MAX_PER_RUN);
  const names = batch.length ? await crmNames() : [];

  const counts: Partial<Record<Outcome, number>> = {};
  let failed = 0;
  const work: { event: CalendlyEvent; invitees: CalendlyInvitee[] }[] = [];
  for (let i = 0; i < batch.length; i += 5) {
    const answers = await Promise.allSettled(
      batch.slice(i, i + 5).map(async (event) => ({
        event,
        invitees: await calendlyAll<CalendlyInvitee>(`${event.uri}/invitees?count=100`),
      })),
    );
    for (const a of answers) {
      if (a.status === "fulfilled") work.push(a.value);
      else {
        failed++;
        console.error("[calendly-sync] reading a booking failed", (a.reason as Error)?.message);
      }
    }
  }

  const saveEvent = async (tx: Tx, { event, invitees }: (typeof work)[number]) => {
    const outcomes: Outcome[] = [];
    const closer = crmPersonName(event.event_memberships[0]?.user_name ?? "", names);
    for (const invitee of invitees) outcomes.push(await saveInvitee(tx, event, invitee, closer));
    await tx`
      insert into crm_calendly_events (event_id, version) values (${calendlyId(event.uri)}, ${version(event)})
      on conflict (event_id) do update set version = excluded.version, seen_at = now()
    `;
    return outcomes;
  };
  const count = (outcomes: Outcome[]) => outcomes.forEach((o) => (counts[o] = (counts[o] ?? 0) + 1));
  // Two runs at once would both make the same new lead: one at a time.
  const lock = (tx: Tx) => tx`select pg_advisory_xact_lock(hashtext('calendly-sync'))`;

  if (options.dry) {
    await db
      .begin(async (tx) => {
        await lock(tx);
        for (const item of work) count(await saveEvent(tx, item));
        throw new DryRun();
      })
      .catch((err) => {
        if (!(err instanceof DryRun)) throw err;
      });
  } else {
    for (const item of work) {
      try {
        count(
          await db.begin(async (tx) => {
            await lock(tx);
            return saveEvent(tx, item);
          }),
        );
      } catch (err) {
        failed++;
        console.error("[calendly-sync] saving", calendlyId(item.event.uri), "failed", (err as Error)?.message);
      }
    }
  }
  if (failed && failed === batch.length) throw new HttpError(502, "calendly_sync_failed", "No Calendly booking could be read or saved. See the log.");
  return { dry: !!options.dry, salesCalls: events.length, changed: changed.length, handled: work.length, failed, ...counts };
}

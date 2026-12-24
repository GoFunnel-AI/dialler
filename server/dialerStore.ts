/**
 * Saves one dialer webhook event (server/dialerEvents.ts decides what to
 * write; this reads what it needs and writes it).
 *
 * One database transaction per event, so the answer to the dialer is a 2xx
 * only once everything is saved, and a failure saves nothing (the dialer then
 * retries):
 * 1. a lock on the event's phone number, so two events about the same person
 *    (or two deliveries of one event) are handled one after the other;
 * 2. the event id goes into crm_dialer_events: if it is already there, this is
 *    a repeat delivery and nothing else happens;
 * 3. read the lead, contacts and existing record, decide, write.
 * An event that writes nothing (an outbound call to a number the CRM doesn't
 * have) is not remembered, so replaying it later, once the lead sync has
 * brought that lead in, still saves it.
 */

import type postgres from "postgres";
import type { Activity, Contact, Lead } from "../src/types.js";
import { crmDb, type CrmTable } from "./crmDb.js";
import {
  applyDialerEvent,
  crmNameForRep,
  engineCallEffect,
  recordIdFor,
  type CrmPerson,
  type DialerAgent,
  type DialerEvent,
  type EventContext,
} from "./dialerEvents.js";
import { LEAD_LOCK } from "./engineRun.js";
import { engineMode } from "./engineRunPlan.js";
import { gofunnelRest } from "./gofunnel.js";

export type SaveResult =
  | { duplicate: true }
  | { skipped: string }
  | { saved: string[]; deleted?: string[] };

type Tx = postgres.TransactionSql;
type Row<T> = { id: string; data: T };

class Skip extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

// ---------------------------------------------------------------------------
// Who the dialer's reps are (cached: the webhook must answer within seconds)

const AGENTS_TTL_MS = 10 * 60_000;
const AGENTS_RETRY_MS = 60_000;
const AGENTS_WAIT_MS = 5_000;
let agentsCache: { agents: DialerAgent[] | null; until: number } | null = null;

/** The dialer's agents (cached); null when the dialer couldn't be asked and nothing is cached. */
async function dialerAgents(): Promise<DialerAgent[] | null> {
  if (agentsCache && agentsCache.until > Date.now()) return agentsCache.agents;
  const ask = gofunnelRest<{ data?: DialerAgent[] }>("GET", "/agents?limit=100").then((answer) =>
    Array.isArray(answer.body.data) ? answer.body.data : null,
  );
  ask.catch(() => {});
  const timeout = new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), AGENTS_WAIT_MS));
  try {
    const agents = await Promise.race([ask, timeout]);
    if (Array.isArray(agents)) {
      agentsCache = { agents, until: Date.now() + AGENTS_TTL_MS };
      return agents;
    }
    console.error("[dialer-webhook] agents list", agents === "timeout" ? "timed out" : "unreadable");
  } catch (err) {
    console.error("[dialer-webhook] agents list failed", (err as Error)?.message);
  }
  // Keep the last good list (if any) and ask again in a minute.
  agentsCache = { agents: agentsCache?.agents ?? null, until: Date.now() + AGENTS_RETRY_MS };
  return agentsCache.agents;
}

async function crmPeople(db: postgres.Sql): Promise<CrmPerson[]> {
  const rows = await db<{ display_name: string; dialer_agent: string | null }[]>`
    select display_name, dialer_agent from public.profiles where dialer_agent is not null
  `;
  return rows.map((r) => ({ displayName: r.display_name, dialerAgent: r.dialer_agent }));
}

/** The CRM name for the call's rep, and whether it could be looked up (the dialer's own name when not). */
async function repFor(db: postgres.Sql, event: DialerEvent): Promise<{ repName: string | null; repResolved: boolean }> {
  if (event.kind !== "call" || !event.call.repName) return { repName: null, repResolved: true };
  const [agents, people] = await Promise.all([dialerAgents(), crmPeople(db)]);
  if (!agents) return { repName: event.call.repName, repResolved: false };
  return { repName: crmNameForRep(event.call.repName, agents, people), repResolved: true };
}

// ---------------------------------------------------------------------------
// Reading and writing inside the transaction

function records<T>(rows: Row<T>[]): T[] {
  return rows.map((r) => ({ ...r.data, id: r.id }));
}

async function upsert(tx: Tx, table: CrmTable, list: { id: string }[]): Promise<void> {
  if (!list.length) return;
  const rows = list.map((r) => ({ id: r.id, data: r }));
  await tx`
    insert into ${tx(table)} (id, data, writer)
    select x.id, x.data, 'server'
    from jsonb_to_recordset(${rows as never}::jsonb) as x(id text, data jsonb)
    on conflict (id) do update set data = excluded.data, writer = excluded.writer
  `;
}

async function readContext(tx: Tx, event: DialerEvent, rep: Pick<EventContext, "repName" | "repResolved">): Promise<EventContext> {
  const recordId = recordIdFor(event);
  const facts = event.kind === "call" ? event.call : event.text;
  const crmLeadId = event.kind === "call" ? event.call.crmLeadId : null;

  const [byId] = records(await tx<Row<Activity>[]>`select id, data from crm_activities where id = ${recordId}`);
  const phoneContacts = facts.phone10
    ? records(await tx<Row<Contact>[]>`select id, data from crm_contacts where phone10 = ${facts.phone10}`)
    : [];
  const leadIds = [
    ...new Set(
      [
        byId?.leadId,
        crmLeadId,
        facts.dialerLeadId ? `gf-lead-${facts.dialerLeadId}` : null,
        ...phoneContacts.map((c) => c.leadId),
      ].filter((v): v is string => !!v),
    ),
  ];
  const leads = leadIds.length
    ? records(await tx<Row<Lead>[]>`select id, data from crm_leads where id = any(${leadIds}::text[])`)
    : [];
  const found = leads.map((l) => l.id);
  const contacts = found.length
    ? records(await tx<Row<Contact>[]>`select id, data from crm_contacts where lead_id = any(${found}::text[])`)
    : [];
  const calls =
    event.kind === "call" && found.length
      ? records(
          await tx<Row<Activity>[]>`
            select id, data from crm_activities where lead_id = any(${found}::text[]) and data->>'kind' = 'call'
          `,
        )
      : [];

  // A call the setter logged and an earlier event already tied to this call id.
  const existing =
    byId ?? (event.kind === "call" ? calls.find((a) => a.dialer?.callId === event.call.callId) ?? null : null);
  const allContacts = [...contacts, ...phoneContacts.filter((c) => !contacts.some((k) => k.id === c.id))];
  return { existing, leads, contacts: allContacts, calls, ...rep };
}

/**
 * The list engine's side of a saved call (plan §5.4; rules in dialerEvents.engineCallEffect), in the same
 * transaction, so a repeat delivery (skipped above) never applies it twice and a failure is retried with the event.
 * Only while the engine is on (CRM_ENGINE shadow or live).
 */
async function engineAfterCall(tx: Tx, event: DialerEvent, activities: Activity[]): Promise<void> {
  if (event.kind !== "call" || engineMode(process.env.CRM_ENGINE) === "off") return;
  const activity = activities.find((a) => a.kind === "call");
  if (!activity?.leadId) return;
  const leadId = activity.leadId;
  // The engine's per-lead lock: an evaluation running now can't write over the connection with what it read before.
  await tx`select pg_advisory_xact_lock(${LEAD_LOCK}, hashtext(${leadId}))`;
  const [ctx] = await tx<{ flow_list_ids: string[]; on_flow_list: boolean; urgent_entered_at: string | null }[]>`
    select
      coalesce((select array_agg(gf_list_id) from crm_engine_lists where family in ('chain', 'webinar') and gf_list_id is not null), '{}') as flow_list_ids,
      exists (select 1 from crm_engine_members m join crm_engine_lists l using (list_id)
        where m.lead_id = ${leadId} and m.exited_at is null and l.family in ('chain', 'webinar')) as on_flow_list,
      (select entered_at::text from crm_engine_members where lead_id = ${leadId} and list_id = 'urgent' and exited_at is null) as urgent_entered_at`;
  const effect = engineCallEffect(activity, event.call, {
    flowListIds: ctx!.flow_list_ids,
    onFlowList: ctx!.on_flow_list,
    urgentEnteredAt: ctx!.urgent_entered_at,
  });
  if (effect.connectedAt) {
    await tx`
      insert into crm_engine_leads as e (lead_id, connected_at) values (${leadId}, ${effect.connectedAt})
      on conflict (lead_id) do update set connected_at = greatest(e.connected_at, excluded.connected_at), updated_at = now()`;
  }
  if (effect.firstCallAt) {
    await tx`
      update crm_engine_members set first_call_at = ${effect.firstCallAt}
      where lead_id = ${leadId} and list_id = 'urgent' and exited_at is null and first_call_at is null`;
  }
  await tx`
    insert into crm_engine_dirty as d (lead_id) values (${leadId})
    on conflict (lead_id) do update set marked_at = least(d.marked_at, excluded.marked_at)`;
}

/** Saves one event. Safe to call again with the same event: the repeat saves nothing. */
export async function saveDialerEvent(event: DialerEvent): Promise<SaveResult> {
  const db = crmDb();
  // Read before the transaction: the agents list is a call to the dialer.
  const rep = await repFor(db, event);
  const facts = event.kind === "call" ? event.call : event.text;
  const lockKey = facts.phone10 ? `dialer-phone:${facts.phone10}` : `dialer-record:${recordIdFor(event)}`;
  try {
    return await db.begin(async (tx) => {
      await tx`select pg_advisory_xact_lock(hashtext(${lockKey}))`;
      const fresh = await tx`
        insert into crm_dialer_events (id, type) values (${event.eventId}, ${event.type})
        on conflict (id) do nothing returning id
      `;
      if (!fresh.length) return { duplicate: true as const };

      const result = applyDialerEvent(event, await readContext(tx, event, rep));
      if (result.skipped !== undefined) throw new Skip(result.skipped);

      await upsert(tx, "crm_leads", result.leads);
      await upsert(tx, "crm_contacts", result.contacts);
      await upsert(tx, "crm_activities", result.activities);
      if (result.deleteActivities.length) {
        await tx`delete from crm_activities where id = any(${result.deleteActivities}::text[])`;
      }
      await engineAfterCall(tx, event, result.activities);
      const saved = [...result.leads, ...result.contacts, ...result.activities].map((r) => r.id);
      await tx`update crm_dialer_events set record_ids = ${saved}::text[] where id = ${event.eventId}`;
      return result.deleteActivities.length ? { saved, deleted: result.deleteActivities } : { saved };
    });
  } catch (err) {
    // Rolled back: the event id is not remembered, so a later replay can still save it.
    if (err instanceof Skip) return { skipped: err.reason };
    throw err;
  }
}

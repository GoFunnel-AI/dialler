/**
 * The Close webhook's reads and writes (plan §5.2); the rules are in ./closeWebhook.ts.
 *
 * - Dedupe: crm_engine_inbound_events (source 'close', event id, Close's date_updated).
 * - Refresh marks: crm_sync_state 'close-refresh' (data.refresh = { closeLeadId: version }); the minute sync
 *   (closeSync.ts) reads at most 50 of them a run.
 * - Instant (lead.created, contact.created, activity.meeting.*): reads the lead from Close (GET only), saves it through
 *   the minute sync's own path, records a dated return when a new Close lead matched an existing CRM lead (§4.4), then
 *   has the engine evaluate it now (and, live, send now), so Urgent membership is written within seconds.
 * - Merge / delete: re-points and closes the crm_close_leads row; a CRM lead with no Close lead left is gone.
 *
 * Nothing here writes to Close.
 */

import { closeLeadId, type CloseLead } from "./closePlan.js";
import { fetchCloseLead, mirrorCloseLead } from "./closeSync.js";
import { actionFor, planLinkChange, type CloseAction, type CloseEvent, type CloseLink } from "./closeWebhook.js";
import { crmDb } from "./crmDb.js";
import { dialerSendsOn } from "./dialerSends.js";
import { evaluateLead, LEAD_LOCK, readLists, sendOutboxNow } from "./engineRun.js";
import { engineMode } from "./engineRunPlan.js";

const REFRESH_STATE = "close-refresh";
/** Marks kept at most: past this, new marks are dropped (the minute sync still sees lead and deal changes itself). */
const REFRESH_CAP = 5000;

export async function claimCloseEvent(event: CloseEvent): Promise<boolean> {
  const rows = await crmDb()`
    insert into crm_engine_inbound_events (source, event_id, version) values ('close', ${event.eventId}, ${event.version})
    on conflict do nothing returning event_id`;
  return rows.length > 0;
}

/** Marks the lead to be read again by the minute sync (a newer version replaces an older mark). */
export async function markCloseRefresh(closeId: string, version: string): Promise<void> {
  const db = crmDb();
  const mark = { refresh: { [closeId]: version } };
  await db`
    insert into crm_sync_state as s (name, data, updated_at) values (${REFRESH_STATE}, ${db.json(mark)}, now())
    on conflict (name) do update set
      data = jsonb_set(s.data, '{refresh}', coalesce(s.data -> 'refresh', '{}'::jsonb) || (excluded.data -> 'refresh')),
      updated_at = now()
    where coalesce(s.data -> 'refresh', '{}'::jsonb) ? ${closeId}
      or (select count(*) from jsonb_object_keys(coalesce(s.data -> 'refresh', '{}'::jsonb))) < ${REFRESH_CAP}`;
}

// ---------------------------------------------------------------------------
// Instant: one lead, read and evaluated now

/** The steps of an instant read, as functions so the test can stand in for the database. */
export interface InstantIo {
  fetchLead(closeId: string): Promise<CloseLead | null>;
  /** Saves it through the Close mirror; the CRM lead it is, or null when it is left out. */
  save(close: CloseLead): Promise<{ leadId: string | null }>;
  /** Records a dated return (§4.4). */
  recordReturn(leadId: string, at: string): Promise<void>;
  /** Marks the lead dirty and evaluates it now (when the engine is on). */
  evaluate(leadId: string): Promise<void>;
  /** Urgent speed (§5.6): the Close event's time on the lead's Urgent membership. */
  stampArrival(leadId: string, at: string): Promise<void>;
  /** Live mode: send the outbox now. */
  sendNow(): Promise<void>;
}

export interface InstantResult {
  leadId: string | null;
  returned: boolean;
  skipped?: string;
}

export async function handleInstant(event: CloseEvent, io: InstantIo): Promise<InstantResult> {
  const close = await io.fetchLead(event.closeLeadId!);
  if (!close) return { leadId: null, returned: false, skipped: "Close no longer has the lead" };
  const { leadId } = await io.save(close);
  if (!leadId) return { leadId: null, returned: false, skipped: "left out (test, staff, or no email or phone)" };
  // A new Close lead the mirror matched to an existing CRM lead (closePlan.sameLead): the person came back (§4.4).
  const returned = event.type === "lead.created" && leadId !== closeLeadId(close.id);
  if (returned) await io.recordReturn(leadId, event.leadCreatedAt ?? close.date_created);
  await io.evaluate(leadId);
  await io.stampArrival(leadId, event.at);
  await io.sendNow();
  return { leadId, returned };
}

function engineNow() {
  return { mode: engineMode(process.env.CRM_ENGINE), sendsOn: dialerSendsOn() };
}

async function markDirty(leadIds: string[]): Promise<void> {
  if (!leadIds.length) return;
  await crmDb()`
    insert into crm_engine_dirty as d (lead_id) select unnest(${leadIds}::text[])
    on conflict (lead_id) do update set marked_at = least(d.marked_at, excluded.marked_at)`;
}

/** Evaluates now when the engine is on; the dirty mark makes the next tick look again either way. */
async function evaluateNow(leadIds: string[]): Promise<void> {
  await markDirty(leadIds);
  const { mode, sendsOn } = engineNow();
  if (mode === "off") return;
  const lists = await readLists(crmDb());
  for (const leadId of leadIds) await evaluateLead(leadId, { mode, sendsOn, lists });
}

export const realInstantIo: InstantIo = {
  fetchLead: fetchCloseLead,
  save: mirrorCloseLead,
  async recordReturn(leadId, at) {
    await crmDb().begin(async (tx) => {
      // The engine's per-lead lock: an evaluation running now can't write over the return with what it read before.
      await tx`select pg_advisory_xact_lock(${LEAD_LOCK}, hashtext(${leadId}))`;
      await tx`
        insert into crm_engine_leads as e (lead_id, returned_at) values (${leadId}, ${at})
        on conflict (lead_id) do update set returned_at = greatest(coalesce(e.returned_at, excluded.returned_at), excluded.returned_at), updated_at = now()`;
    });
  },
  evaluate: (leadId) => evaluateNow([leadId]),
  async stampArrival(leadId, at) {
    if (engineNow().mode === "off") return;
    await crmDb()`
      update crm_engine_members set arrival_event_at = ${at}
      where lead_id = ${leadId} and list_id = 'urgent' and exited_at is null and arrival_event_at is null`;
  },
  async sendNow() {
    const { mode, sendsOn } = engineNow();
    if (mode !== "live" || !sendsOn) return;
    const result = await sendOutboxNow(await readLists(crmDb()), mode, sendsOn);
    if (result) console.log("[close-webhook] sent now", JSON.stringify(result));
  },
};

// ---------------------------------------------------------------------------
// Merges and deletes

export async function handleLinkChange(event: CloseEvent): Promise<{ touched: string[]; gone: string[] } | null> {
  const ids = [event.type === "lead.merged" ? event.merge?.source : event.closeLeadId, event.merge?.destination].filter((x): x is string => !!x);
  const plan = await crmDb().begin(async (tx) => {
    // Every Close lead of the CRM leads involved, locked: two merges at once see each other's changes.
    const links = await tx<CloseLink[]>`
      select close_id, lead_id, deleted_at is not null as deleted from crm_close_leads
      where lead_id in (select lead_id from crm_close_leads where close_id = any(${ids}::text[]))
      order by close_id for update`;
    const change = planLinkChange(event, links);
    if (!change || !change.touched.length) return null;
    await tx`
      update crm_close_leads set deleted_at = coalesce(deleted_at, now()),
        merged_from_lead_id = case when ${change.repointTo}::text is null then merged_from_lead_id else lead_id end,
        lead_id = coalesce(${change.repointTo}::text, lead_id)
      where close_id = ${change.closeId}`;
    return change;
  });
  if (!plan) return null;
  await evaluateNow(plan.touched);
  return { touched: plan.touched, gone: plan.gone };
}

/** The background work for one event (api/webhooks/close.ts runs it after answering). */
export async function closeWebhookWork(event: CloseEvent, action: CloseAction = actionFor(event)): Promise<void> {
  try {
    if (action === "instant") {
      const result = await handleInstant(event, realInstantIo);
      console.log("[close-webhook]", event.type, event.eventId, JSON.stringify(result));
    } else if (action === "merge" || action === "delete") {
      const result = await handleLinkChange(event);
      console.log("[close-webhook]", event.type, event.eventId, JSON.stringify(result));
    }
  } catch (err) {
    // Close got its 200 and won't send it again: leave it to the minute sync to read the lead.
    if (event.closeLeadId) await markCloseRefresh(event.closeLeadId, event.version).catch(() => {});
    throw err;
  }
}

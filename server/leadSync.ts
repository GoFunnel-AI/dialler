/**
 * The lead sync: brings the dialer's new leads into the CRM. Run every minute
 * by the schedule (api/sync/leads.ts); the rules are in ./leadSyncMap.ts.
 *
 * Where it keeps its place: two server-only tables
 * (supabase/migrations/20261222110000_crm_lead_sync.sql). `crm_sync_state`
 * row "lead-sync" holds the newest dialer createdAt it has handled (`cursor`)
 * and when the first run was (`backfilledAt`). `crm_dialer_leads` holds every
 * dialer lead it has seen, with what the dialer said last time.
 *
 * One run, all in one database transaction:
 * 1. Takes a lock, so two runs (the schedule and an admin) never overlap; a
 *    second one answers "busy" and does nothing.
 * 2. Reads the dialer's leads newest first, page by page, back to 10 minutes
 *    before the cursor (a lead saved a moment late is still caught), within a
 *    time budget. The first run reads the last 30 days, at most 500 leads,
 *    and adds them without cards.
 * 3. Adds new leads and contacts, merges changed dialer fields into existing
 *    ones (in the database, `data || changes`, so a field the team changes at
 *    the same moment is kept), and adds cards for leads that just came in.
 *    A run that finds nothing new changes no CRM record (it only notes, in
 *    its own row, when it ran).
 */

import type postgres from "postgres";
import { crmDb } from "./crmDb.js";
import { gofunnelTool } from "./gofunnel.js";
import { phone10, planSync, readLeadPage, type DialerLead, type DialerSnapshot, type SeenLead } from "./leadSyncMap.js";

const STATE_NAME = "lead-sync";
/** Any fixed number: the lock only this sync takes. */
const LOCK_KEY = 7_160_421_001;
const BACKFILL_MS = 30 * 24 * 60 * 60 * 1000;
const BACKFILL_MAX_LEADS = 500;
const OVERLAP_MS = 10 * 60 * 1000;
/** Stop asking the dialer for more pages after this long (each page takes ~3 s). */
const READ_BUDGET_MS = 25_000;
const MAX_LEADS_PER_RUN = 200;

interface SyncState {
  /** The newest dialer createdAt handled by a run that read everything back to its window. */
  cursor?: string;
  backfilledAt?: string;
  lastRun?: LeadSyncResult;
}

export interface LeadSyncResult {
  at: string;
  /** False when another run held the lock: nothing was done. */
  ran: boolean;
  firstRun: boolean;
  /** Dialer leads read in this run's window. */
  read: number;
  added: number;
  /** Existing leads or contacts that took a dialer change. */
  updated: number;
  /** New dialer leads with the phone of a lead the sync made earlier (linked, not added). */
  duplicates: number;
  /** Dialer rows left out because their id or createdAt was unusable. */
  skipped: number;
  cards: number;
  /** False when the time budget ran out before the window was read: the cursor stays put. */
  complete: boolean;
  cursor: string | null;
}

/** The dialer's leads created at or after `since`, newest first, as far as the budget allows. */
async function readDialerLeads(
  since: number,
  firstRun: boolean,
): Promise<{ leads: DialerLead[]; complete: boolean; skipped: number }> {
  const started = Date.now();
  const pageSize = firstRun ? 100 : 25;
  const max = firstRun ? BACKFILL_MAX_LEADS : MAX_LEADS_PER_RUN;
  const found = new Map<string, DialerLead>();
  let skipped = 0;
  const done = (complete: boolean) => ({ leads: [...found.values()], complete, skipped });
  for (let page = 1; ; page++) {
    if (found.size >= max) return done(firstRun);
    if (Date.now() - started > READ_BUDGET_MS) return done(false);
    const read = readLeadPage(await gofunnelTool("list", { entity: "lead", pageSize, page }));
    skipped += read.skipped;
    for (const lead of read.leads) {
      if (Date.parse(lead.createdAt) >= since && found.size < max) found.set(lead.id, lead);
    }
    const oldest = read.leads.at(-1);
    if (!read.morePages || !oldest || Date.parse(oldest.createdAt) < since) return done(true);
  }
}

/** Adds rows whose id is new; returns the ids it added. */
async function insertNew(tx: postgres.TransactionSql, table: string, records: { id: string }[]): Promise<Set<string>> {
  if (!records.length) return new Set();
  const rows = records.map((r) => ({ id: r.id, data: r }));
  const added = await tx<{ id: string }[]>`
    insert into ${tx(table)} (id, data, writer)
    select x.id, x.data, 'server'
    from jsonb_to_recordset(${tx.json(rows as never)}::jsonb) as x(id text, data jsonb)
    on conflict (id) do nothing
    returning id
  `;
  return new Set(added.map((r) => r.id));
}

/** Merges `changes` into existing rows (`data || changes`); returns how many changed. */
async function mergeChanges(tx: postgres.TransactionSql, table: string, rows: { id: string; changes: object }[]): Promise<number> {
  if (!rows.length) return 0;
  const changed = await tx`
    update ${tx(table)} as t
    set data = t.data || x.changes, writer = 'server'
    from jsonb_to_recordset(${tx.json(rows as never)}::jsonb) as x(id text, changes jsonb)
    where t.id = x.id and t.data || x.changes is distinct from t.data
    returning t.id
  `;
  return changed.length;
}

export async function syncLeads(): Promise<LeadSyncResult> {
  const db = crmDb();
  const at = new Date().toISOString();
  return db.begin(async (tx) => {
    const [lock] = await tx<{ locked: boolean }[]>`select pg_try_advisory_xact_lock(${LOCK_KEY}) as locked`;
    if (!lock?.locked) {
      return { at, ran: false, firstRun: false, read: 0, added: 0, updated: 0, duplicates: 0, skipped: 0, cards: 0, complete: false, cursor: null };
    }

    const [stateRow] = await tx<{ data: SyncState }[]>`select data from crm_sync_state where name = ${STATE_NAME}`;
    const state: SyncState = stateRow?.data ?? {};
    const firstRun = !state.backfilledAt;
    const mark = state.cursor ?? state.backfilledAt;
    const since = firstRun || !mark ? Date.now() - BACKFILL_MS : Date.parse(mark) - OVERLAP_MS;

    const { leads, complete, skipped } = await readDialerLeads(since, firstRun);
    if (skipped) console.warn("[lead-sync] skipped dialer rows with an unusable id or createdAt:", skipped);
    const ids = leads.map((l) => l.id);

    const seenRows = ids.length
      ? await tx<{ dialer_lead_id: string; lead_id: string; synced: DialerSnapshot }[]>`
          select dialer_lead_id, lead_id, synced from crm_dialer_leads where dialer_lead_id = any(${ids}::text[])`
      : [];
    const seen = new Map<string, SeenLead>(seenRows.map((r) => [r.dialer_lead_id, { leadId: r.lead_id, synced: r.synced }]));

    const phones = [...new Set(leads.filter((l) => !seen.has(l.id)).map((l) => phone10(l.phone)).filter((p): p is string => !!p))];
    // Who may own a phone: only a lead this sync made itself (crm_dialer_leads is server-only) and
    // that is still in the CRM. Contacts anyone saved only mark a new lead as a possible duplicate.
    const ownerRows = phones.length
      ? await tx<{ phone10: string; lead_id: string }[]>`
          select d.phone10, d.lead_id from crm_dialer_leads d
          join crm_leads l on l.id = d.lead_id
          where d.phone10 = any(${phones}::text[]) and d.lead_id = 'gf-lead-' || d.dialer_lead_id
          order by d.dialer_created_at, d.dialer_lead_id`
      : [];
    const phoneOwners = new Map<string, string>();
    for (const r of ownerRows) if (!phoneOwners.has(r.phone10)) phoneOwners.set(r.phone10, r.lead_id);
    const crmPhoneRows = phones.length
      ? await tx<{ phone10: string }[]>`select distinct phone10 from crm_contacts where phone10 = any(${phones}::text[])`
      : [];
    const phonesInCrm = new Set(crmPhoneRows.map((r) => r.phone10));

    const plan = planSync({ leads, seen, phoneOwners, phonesInCrm, cards: !firstRun, now: new Date() });

    const addedLeads = await insertNew(tx, "crm_leads", plan.leads);
    await insertNew(tx, "crm_contacts", plan.contacts.filter((c) => addedLeads.has(c.leadId)));
    const cards = await insertNew(tx, "crm_notifications", plan.cards.filter((n) => n.leadId && addedLeads.has(n.leadId)));
    const updated =
      (await mergeChanges(tx, "crm_leads", plan.leadChanges)) + (await mergeChanges(tx, "crm_contacts", plan.contactChanges));

    if (plan.seen.length) {
      const rows = plan.seen.map((s) => ({
        dialer_lead_id: s.dialerLeadId,
        lead_id: s.leadId,
        synced: s.synced,
        dialer_created_at: s.createdAt,
      }));
      await tx`
        insert into crm_dialer_leads (dialer_lead_id, lead_id, synced, dialer_created_at)
        select x.dialer_lead_id, x.lead_id, x.synced, x.dialer_created_at
        from jsonb_to_recordset(${tx.json(rows as never)}::jsonb)
          as x(dialer_lead_id text, lead_id text, synced jsonb, dialer_created_at timestamptz)
        on conflict (dialer_lead_id) do update set synced = excluded.synced
      `;
    }

    const newest = leads.reduce<string | undefined>((max, l) => (!max || l.createdAt > max ? l.createdAt : max), undefined);
    const cursor = complete && newest && (!state.cursor || newest > state.cursor) ? newest : (state.cursor ?? null);
    const result: LeadSyncResult = {
      at,
      ran: true,
      firstRun,
      read: leads.length,
      added: addedLeads.size,
      updated,
      duplicates: plan.duplicates.length,
      skipped,
      cards: cards.size,
      complete,
      cursor,
    };

    // Its own row only (no CRM record changes on a quiet minute): shows when it last ran and what it did.
    const next: SyncState = { ...state, cursor: cursor ?? undefined, backfilledAt: state.backfilledAt ?? at, lastRun: result };
    await tx`
      insert into crm_sync_state (name, data, updated_at) values (${STATE_NAME}, ${tx.json(next as never)}, now())
      on conflict (name) do update set data = excluded.data, updated_at = now()
    `;
    return result;
  });
}

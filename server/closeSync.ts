/**
 * The Close mirror, Close → CRM: new leads, and what changed on leads, contacts
 * and deals. Runs every minute (api/sync/close.ts) and only reads from Close;
 * the rules are in ./closePlan.ts.
 *
 * A run asks Close which leads (or their deals) changed since the last complete
 * run, less ten minutes, and handles the ones it hasn't seen at that version,
 * oldest first, up to MAX_PER_RUN. Until everything is looked at the start point
 * stays where it is, so a run cut short loses nothing. Each lead is saved in
 * its own transaction: one that fails is kept in `retry` and tried again after
 * the others, every run, until it is saved. A lead is never given up on: it
 * could be a Do Not Call.
 *
 * Every read also refreshes the lead's `close` copy (Close's raw Source,
 * funnels, webinar fields, statuses and deal stages, plan §5.3) and keeps it in
 * the snapshot. `scripts/closeCopyBackfill.ts` fills it for leads Close hasn't
 * changed since.
 */

import type postgres from "postgres";
import type { Contact, Lead, Opportunity } from "../src/types.js";
import { closeGet } from "./close.js";
import {
  contactChanges,
  leadChanges,
  leftOut,
  newLead,
  sameLead,
  setChanges,
  snapshotOf,
  type CloseLead,
  type CloseSnapshot,
} from "./closePlan.js";
import { crmDb } from "./crmDb.js";
import { HttpError } from "./http.js";
import { newLeadCard, phone10 } from "./leadSyncMap.js";

const STATE_NAME = "close-sync";
/** When the import's files were taken out of Close: the first run catches up from here. */
const IMPORTED_AT = "2026-12-22T17:30:00.000Z";
const OVERLAP_MS = 10 * 60_000;
const MAX_PER_RUN = 150;
const PAGE = 200;
const BUDGET_MS = 50_000;
/** The function's time limit (vercel.json): after this a run is over, however it ended. */
const MAX_RUN_MS = 120_000;
const FIELDS = "id,name,display_name,description,status_label,date_created,date_updated,contacts,opportunities,custom";

type Tx = postgres.TransactionSql;
type Counts = Record<"newLeads" | "matched" | "leadsChanged" | "contactsAdded" | "contactsFilled" | "setsAdded" | "setsChanged" | "dnc" | "cards" | "leftOut", number>;

interface State {
  since?: string;
  /** Leads that failed: Close lead id → the version to save. */
  retry?: Record<string, string>;
  /** Leads left out (test, staff, no email or phone) at this version: looked at again when they change. */
  left?: Record<string, string>;
  /** A run is going on until then: two at once would overwrite each other's `retry`. */
  busyUntil?: string;
  lastRun?: unknown;
}

async function insertNew(tx: Tx, table: string, record: { id: string }): Promise<number> {
  const rows = await tx`
    insert into ${tx(table)} (id, data, writer) values (${record.id}, ${tx.json(record as never)}, 'server')
    on conflict (id) do nothing returning id
  `;
  return rows.length;
}
async function patch(tx: Tx, table: string, id: string, fields: object): Promise<void> {
  await tx`update ${tx(table)} set data = data || ${tx.json(fields as never)}, writer = 'server' where id = ${id}`;
}

/** Every lead that changed since `since` (or whose deal did), with when. */
async function changedLeads(since: string): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  const note = (id: string, at: string) => {
    if (!found.has(id) || found.get(id)! < at) found.set(id, at);
  };
  interface Page<T> { data: T[]; has_more: boolean }
  for (let skip = 0; ; skip += PAGE) {
    const page = await closeGet<Page<{ id: string; date_updated: string }>>("lead/", {
      query: `date_updated > "${since}" sort:date_updated`, _fields: "id,date_updated", _limit: String(PAGE), _skip: String(skip),
    });
    for (const l of page.data) note(l.id, l.date_updated);
    if (!page.has_more || !page.data.length) break;
  }
  for (let skip = 0; ; skip += 100) {
    const page = await closeGet<Page<{ lead_id: string; date_updated: string }>>("opportunity/", {
      date_updated__gte: since, _fields: "id,lead_id,date_updated", _limit: "100", _skip: String(skip),
    });
    for (const o of page.data) note(o.lead_id, o.date_updated);
    if (!page.has_more || !page.data.length) break;
  }
  return found;
}

async function saveLead(
  tx: Tx, close: CloseLead, version: string, users: ReadonlyMap<string, string>, now: Date, fields: Record<string, number>,
): Promise<Partial<Counts>> {
  const snapshot = snapshotOf(close, users);
  const [row] = await tx<{ lead_id: string; snapshot: CloseSnapshot | null }[]>`
    select lead_id, snapshot from crm_close_leads where close_id = ${close.id}
  `;
  const counts: Partial<Counts> = {};
  const remember = (leadId: string) => tx`
    insert into crm_close_leads (close_id, lead_id, snapshot, close_updated_at)
    values (${close.id}, ${leadId}, ${tx.json(snapshot as never)}, ${version})
    on conflict (close_id) do update set snapshot = excluded.snapshot, close_updated_at = excluded.close_updated_at, seen_at = now()
  `;

  let leadId: string | undefined = row?.lead_id;
  if (!leadId) {
    if (leftOut(close)) return { leftOut: 1 };
    // The Calendly sync makes leads too: one at a time, so a new person comes in once.
    await tx`select pg_advisory_xact_lock(hashtext('calendly-sync'))`;
    const phones = snapshot.phones.map(phone10).filter((p): p is string => !!p);
    const candidates = await tx<{ data: Contact }[]>`
      select c.data from crm_contacts c join crm_leads l on l.id = c.lead_id
      where lower(c.data ->> 'email') = any(${snapshot.emails}::text[]) or c.phone10 = any(${phones}::text[])
      order by l.data ->> 'createdAt'
    `;
    leadId = sameLead(close, snapshot, candidates.map((c) => c.data)) ?? undefined;
    if (leadId) counts.matched = 1;
  }

  if (!leadId) {
    const made = newLead(close, snapshot);
    if (await insertNew(tx, "crm_leads", made.lead)) {
      counts.newLeads = 1;
      if (made.lead.dnc) counts.dnc = 1;
      for (const c of made.contacts) await insertNew(tx, "crm_contacts", c);
      const card = newLeadCard(made.lead, close.id, now);
      if (card) counts.cards = await insertNew(tx, "crm_notifications", card);
    }
    leadId = made.lead.id;
  }

  const [found] = await tx<{ data: Lead }[]>`select data from crm_leads where id = ${leadId} for update`;
  // Someone deleted it in the CRM: it stays deleted.
  if (!found) {
    await remember(leadId);
    return counts;
  }
  const before = row?.snapshot ?? null;
  let original: Lead | null = null;
  if (row && !before && leadId === `close-${close.id}`) {
    const [{ n }] = (await tx`select count(*)::int as n from crm_close_leads where lead_id = ${leadId}`) as unknown as [{ n: number }];
    if (n === 1) {
      const [old] = await tx<{ old_data: Lead }[]>`
        select old_data from public.crm_close_original(${leadId})
      `;
      original = old?.old_data ?? found.data;
    }
  }

  if (!counts.newLeads) {
    const changes = leadChanges(found.data, snapshot, before, original);
    if (Object.keys(changes).length) {
      await patch(tx, "crm_leads", leadId, changes);
      counts.leadsChanged = 1;
      for (const f of Object.keys(changes)) fields[f] = (fields[f] ?? 0) + 1;
      if (changes.dnc) counts.dnc = 1;
    }
    const have = await tx<{ id: string; data: Contact }[]>`select id, data from crm_contacts where lead_id = ${leadId}`;
    const contacts = contactChanges(close, leadId, have.map((c) => ({ ...c.data, id: c.id })), before);
    for (const c of contacts.added) counts.contactsAdded = (counts.contactsAdded ?? 0) + (await insertNew(tx, "crm_contacts", c));
    for (const c of contacts.filled) await patch(tx, "crm_contacts", c.id, c.changes);
    if (contacts.filled.length) counts.contactsFilled = contacts.filled.length;
  }

  // Another lead of someone the CRM already has: its old deals are in the CRM; only what moves from now on counts.
  if (before || original || counts.newLeads) {
    const rows = await tx<{ id: string; data: Opportunity }[]>`select id, data from crm_opportunities where lead_id = ${leadId}`;
    const sets = setChanges(close, leadId, rows.map((s) => ({ ...s.data, id: s.id })), before, now);
    if (sets.added.length) {
      const [first] = await tx<{ id: string }[]>`select id from crm_contacts where lead_id = ${leadId} order by id limit 1`;
      for (const s of sets.added) {
        const set: Opportunity = { ...s, contactId: first?.id ?? "" };
        counts.setsAdded = (counts.setsAdded ?? 0) + (await insertNew(tx, "crm_opportunities", set));
      }
    }
    for (const s of sets.changed) await patch(tx, "crm_opportunities", s.id, s.changes);
    if (sets.changed.length) counts.setsChanged = sets.changed.length;
  }
  await remember(leadId);
  return counts;
}

// ---------------------------------------------------------------------------
// One lead, now (the Close webhook, server/closeWebhookStore.ts)

const USERS_TTL_MS = 10 * 60_000;
let usersCache: { users: Map<string, string>; until: number } | null = null;

/** Close's users (id → name), for the "Owner"-style fields; cached ten minutes. */
async function closeUsers(): Promise<Map<string, string>> {
  if (usersCache && usersCache.until > Date.now()) return usersCache.users;
  const list = await closeGet<{ data: { id: string; first_name: string | null; last_name: string | null }[] }>("user/", { _limit: "200", _fields: "id,first_name,last_name" });
  const users = new Map(list.data.map((u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ")]));
  usersCache = { users, until: Date.now() + USERS_TTL_MS };
  return users;
}

/** One Close lead, read now (GET only). Null when Close no longer has it (deleted or merged away). */
export async function fetchCloseLead(closeId: string): Promise<CloseLead | null> {
  try {
    return await closeGet<CloseLead>(`lead/${encodeURIComponent(closeId)}/`, { _fields: FIELDS });
  } catch (err) {
    if (err instanceof HttpError && err.status === 404) return null;
    throw err;
  }
}

/**
 * Saves one Close lead through the same path as the minute sync (saveLead), at its own `date_updated`, so the next
 * sync run skips it. Answers the CRM lead it is (null when it is left out: test, staff, no email or phone).
 */
export async function mirrorCloseLead(close: CloseLead): Promise<{ leadId: string | null; counts: Record<string, number> }> {
  const users = await closeUsers();
  const db = crmDb();
  const counts = await db.begin((tx) => saveLead(tx, close, close.date_updated, users, new Date(), {}));
  const [row] = await db<{ lead_id: string }[]>`select lead_id from crm_close_leads where close_id = ${close.id}`;
  return { leadId: row?.lead_id ?? null, counts: counts as Record<string, number> };
}

// ---------------------------------------------------------------------------
// Refresh marks from the Close webhook (crm_sync_state 'close-refresh': data.refresh = { closeId: version })

const REFRESH_STATE = "close-refresh";
/** Marked leads read per run (plan §5.2: up to 50 a minute). */
export const REFRESH_PER_RUN = 50;

/** The oldest marks first, at most `limit`. */
export function takeRefresh(marks: Record<string, string> | undefined, limit = REFRESH_PER_RUN): [string, string][] {
  return Object.entries(marks ?? {})
    .filter(([id, at]) => typeof at === "string" && id)
    .sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]))
    .slice(0, limit);
}

class DryRun extends Error {}

/** One run. `dry`: does everything, then undoes it, so an admin can see the numbers first. */
export async function syncClose(options: { dry?: boolean; max?: number } = {}) {
  const started = Date.now();
  const db = crmDb();
  let state: State;
  if (options.dry) {
    const [row] = await db<{ data: State }[]>`select data from crm_sync_state where name = ${STATE_NAME}`;
    state = row?.data ?? {};
  } else {
    const busy = { busyUntil: new Date(started + MAX_RUN_MS).toISOString() };
    const [row] = await db<{ data: State }[]>`
      insert into crm_sync_state as s (name, data, updated_at) values (${STATE_NAME}, ${db.json(busy)}, now())
      on conflict (name) do update set data = s.data || excluded.data, updated_at = now()
      where coalesce((s.data ->> 'busyUntil')::timestamptz, '-infinity') < now()
      returning data
    `;
    if (!row) return { busy: true };
    state = row.data;
  }
  const changed = await changedLeads(state.since ?? IMPORTED_AT);
  const retry: Record<string, string> = { ...state.retry };
  for (const [id, at] of Object.entries(retry)) if (!changed.has(id)) changed.set(id, at);
  // Leads the Close webhook asked to read again (a contact or deal changed): read whatever version we last saw.
  const [marked] = await db<{ data: { refresh?: Record<string, string> } }[]>`select data from crm_sync_state where name = ${REFRESH_STATE}`;
  const refresh = new Map(takeRefresh(marked?.data.refresh));
  for (const [id, at] of refresh) if (!changed.has(id) || changed.get(id)! < at) changed.set(id, at);
  const seen = new Map(
    (
      await db<{ close_id: string; at: Date | null }[]>`
        select close_id, close_updated_at as at from crm_close_leads where close_id = any(${[...changed.keys()]}::text[])
      `
    ).map((r) => [r.close_id, r.at?.getTime() ?? 0]),
  );
  const left: Record<string, string> = {};
  const todo = [...changed]
    .filter(([id, at]) => refresh.has(id) || (Date.parse(at) > (seen.get(id) ?? 0) && state.left?.[id] !== at))
    .sort((a, b) => Number(a[0] in retry) - Number(b[0] in retry) || a[1].localeCompare(b[1]));
  const open = new Set(todo.map(([id]) => id));
  for (const id of Object.keys(retry)) if (!open.has(id)) delete retry[id];
  const batch = todo.slice(0, options.max ?? MAX_PER_RUN);
  for (const [id, at] of Object.entries(state.left ?? {})) if (changed.has(id)) left[id] = at;

  const users = new Map<string, string>();
  if (batch.length) {
    const list = await closeGet<{ data: { id: string; first_name: string | null; last_name: string | null }[] }>("user/", { _limit: "200", _fields: "id,first_name,last_name" });
    for (const u of list.data) users.set(u.id, [u.first_name, u.last_name].filter(Boolean).join(" "));
  }

  const totals: Partial<Counts> = {};
  const refreshed: string[] = [];
  let handled = 0;
  let failed = 0;
  const now = new Date();
  const fields: Record<string, number> = {};
  const add = (counts: Partial<Counts>) => {
    for (const [k, n] of Object.entries(counts) as [keyof Counts, number][]) totals[k] = (totals[k] ?? 0) + n;
  };

  for (let i = 0; i < batch.length && Date.now() - started < BUDGET_MS; i += 10) {
    const part = batch.slice(i, i + 10);
    const answers = await Promise.allSettled(part.map(([id]) => closeGet<CloseLead>(`lead/${id}/`, { _fields: FIELDS })));
    const one = async (n: number) => {
      const answer = answers[n]!;
      const [id, at] = part[n]!;
      try {
        if (answer.status === "rejected") {
          // Deleted or merged away in Close: nothing is deleted here.
          if (answer.reason instanceof HttpError && answer.reason.status === 404) {
            handled++;
            delete retry[id];
            left[id] = at;
            if (refresh.has(id)) refreshed.push(id);
            return;
          }
          throw answer.reason;
        }
        const close = answer.value;
        const save = (tx: Tx) => saveLead(tx, close, at, users, now, fields);
        let counts: Partial<Counts> = {};
        if (options.dry) {
          await db
            .begin(async (tx) => {
              counts = await save(tx);
              throw new DryRun();
            })
            .catch((err) => {
              if (!(err instanceof DryRun)) throw err;
            });
        } else {
          counts = await db.begin(save);
        }
        add(counts);
        if (counts.leftOut) left[id] = at;
        handled++;
        delete retry[id];
        if (refresh.has(id)) refreshed.push(id);
      } catch (err) {
        failed++;
        retry[id] = at;
        console.error("[close-sync]", id, "failed", (err as Error)?.message);
      }
    };
    // Three at a time: as many as the database client has connections.
    let next = 0;
    await Promise.all([0, 1, 2].map(async () => {
      while (next < part.length) await one(next++);
    }));
  }

  const complete = handled + failed === todo.length;
  const result = { dry: !!options.dry, changed: changed.size, refreshed: refreshed.length, toDo: todo.length, handled, failed, retrying: Object.keys(retry).length, complete, seconds: Math.round((Date.now() - started) / 1000), ...totals, fields };
  if (!options.dry) {
    const next: State = {
      since: complete ? new Date(started - OVERLAP_MS).toISOString() : (state.since ?? IMPORTED_AT),
      retry,
      left,
      lastRun: { at: new Date(started).toISOString(), ...result },
    };
    await db`
      insert into crm_sync_state (name, data, updated_at) values (${STATE_NAME}, ${db.json(next as never)}, now())
      on conflict (name) do update set data = excluded.data, updated_at = now()
    `;
    if (refreshed.length) {
      // Only the marks read here, and only if the webhook hasn't marked them again since (a newer version).
      const done = Object.fromEntries(refreshed.map((id) => [id, refresh.get(id)!]));
      await db`
        update crm_sync_state set updated_at = now(), data = jsonb_set(data, '{refresh}', (
          select coalesce(jsonb_object_agg(e.key, e.value), '{}'::jsonb) from jsonb_each(data -> 'refresh') e
          where not (${db.json(done)}::jsonb ? e.key and ${db.json(done)}::jsonb -> e.key = e.value)))
        where name = ${REFRESH_STATE}`;
    }
  }
  if (failed && !handled) throw new HttpError(502, "close_sync_failed", "No Close lead could be read or saved. See the log.");
  return result;
}

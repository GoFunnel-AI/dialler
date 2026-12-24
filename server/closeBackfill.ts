/**
 * The two go-live Close backfills, run on Vercel (where CLOSE_API_KEY and CRM_DATABASE_URL are) in bounded batches
 * by an admin: POST /api/engine/close-backfill?kind=copy|calls. Each call carries on where the last one stopped (a
 * cursor in crm_sync_state) and says how far it got. Close: GET only.
 *
 * - `copy`: every CRM lead's `close` copy (plan §5.3), the same as scripts/closeCopyBackfill.ts: Close leads oldest
 *   change first, so the newest Close lead of a CRM lead is written last. A copy is written only where it is still
 *   the one read moments before (a fresher one from the minute sync is never replaced).
 * - `calls`: Close's call history for leads whose latest arrival is in the last 30 days (plan §4.5), AFTER the
 *   engine has evaluated every lead. An answered call newer than the lead's `connected_at` raises it, under the
 *   engine's own per-lead lock (each evaluation rewrites the whole crm_engine_leads row, so an unlocked write could
 *   be lost), and marks the lead to be evaluated again.
 */

import type { CloseCopy } from "../src/types.js";
import { closeGet } from "./close.js";
import { closeCopyOf, sameCopy, type CloseLead } from "./closePlan.js";
import { crmDb } from "./crmDb.js";
import { lastAnsweredCloseCall, type CloseCall } from "./engineFacts.js";
import { LEAD_LOCK } from "./engineRun.js";
import { setLocalTimeouts } from "./engineSync.js";

export type BackfillKind = "copy" | "calls";
const STATE: Record<BackfillKind, string> = { copy: "engine-close-backfill-copy", calls: "engine-close-backfill-calls" };
const PAGE = 200;
const CALL_PAGE = 100;
/** Stop starting new Close reads after this (the function may run 120 s). */
const BUDGET_MS = 70_000;
const START = "2000-01-01T00:00:00.000Z";

export interface CopyCursor {
  /** Close leads with date_updated >= this are still to read… */
  after: string;
  /** …less the first `skip` of them (already read at exactly `after`). */
  skip: number;
  done: boolean;
  read: number;
  written: number;
  current: number;
  changedMeanwhile: number;
}
export interface CallsCursor {
  /** Leads are read by lead id: everything up to and including this one is done. */
  after: string;
  done: boolean;
  read: number;
  newerCall: number;
}

/** A batch size from the request: a whole number from 1 to `max`, else `fallback`. */
export function batchSize(value: string | null, fallback: number, max: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? Math.min(n, max) : fallback;
}

/**
 * Where the next page of Close leads (sorted by date_updated) starts. Leads at exactly the last time of this page
 * are skipped next time, so a page of identical times never repeats forever.
 */
export function nextCopyCursor(cursor: Pick<CopyCursor, "after" | "skip">, page: readonly { date_updated: string }[], hasMore: boolean): Pick<CopyCursor, "after" | "skip" | "done"> {
  if (!page.length || !hasMore) {
    const last = page.length ? new Date(page[page.length - 1]!.date_updated).toISOString() : cursor.after;
    return { after: last, skip: 0, done: true };
  }
  const last = new Date(page[page.length - 1]!.date_updated).toISOString();
  const atLast = page.filter((l) => new Date(l.date_updated).toISOString() === last).length;
  return last === cursor.after ? { after: last, skip: cursor.skip + page.length, done: false } : { after: last, skip: atLast, done: false };
}

async function readState<T>(kind: BackfillKind, fresh: T): Promise<T> {
  const [row] = await crmDb()<{ data: T }[]>`select data from crm_sync_state where name = ${STATE[kind]}`;
  return row?.data ?? fresh;
}
async function saveState(kind: BackfillKind, data: unknown) {
  const db = crmDb();
  await db`
    insert into crm_sync_state (name, data, updated_at) values (${STATE[kind]}, ${db.json(data as never)}, now())
    on conflict (name) do update set data = excluded.data, updated_at = now()`;
}

export async function resetBackfill(kind: BackfillKind) {
  await crmDb()`delete from crm_sync_state where name = ${STATE[kind]}`;
}

export async function backfillProgress() {
  return {
    copy: await readState<CopyCursor | null>("copy", null),
    calls: await readState<CallsCursor | null>("calls", null),
  };
}

/** Up to `limit` Close leads' copies. `dry`: counts what it would write, writes nothing, keeps the cursor. */
export async function copyBatch(limit: number, dry: boolean) {
  const started = Date.now();
  const db = crmDb();
  const fresh: CopyCursor = { after: START, skip: 0, done: false, read: 0, written: 0, current: 0, changedMeanwhile: 0 };
  let cursor = await readState<CopyCursor>("copy", fresh);
  const run = { read: 0, written: 0, current: 0, changedMeanwhile: 0, notInCrm: 0 };
  while (!cursor.done && run.read < limit && Date.now() - started < BUDGET_MS) {
    const page = await closeGet<{ data: CloseLead[]; has_more: boolean }>("lead/", {
      query: `date_updated >= "${cursor.after}" sort:date_updated`,
      _fields: "id,status_label,date_updated,opportunities,custom",
      _limit: String(Math.min(PAGE, limit - run.read)),
      _skip: String(cursor.skip),
    });
    run.read += page.data.length;
    const links = await db<{ close_id: string; lead_id: string }[]>`
      select close_id, lead_id from crm_close_leads where close_id = any(${page.data.map((l) => l.id)}::text[])`;
    const leadOf = new Map(links.map((r) => [r.close_id, r.lead_id]));
    // Within the page the later change wins too.
    const copies = new Map<string, CloseCopy>();
    for (const l of page.data) {
      const leadId = leadOf.get(l.id);
      if (leadId) copies.set(leadId, closeCopyOf(l));
      else run.notInCrm++;
    }
    const ids = [...copies.keys()];
    const current = new Map(
      (await db<{ id: string; close: CloseCopy | null }[]>`select id, data -> 'close' as close from crm_leads where id = any(${ids}::text[])`).map((r) => [r.id, r.close]),
    );
    const toWrite = ids.filter((id) => current.has(id) && !sameCopy(copies.get(id), current.get(id) ?? undefined));
    run.current += ids.filter((id) => current.has(id)).length - toWrite.length;
    if (!dry && toWrite.length) {
      const rows = toWrite.map((id) => ({ id, close: copies.get(id), old: current.get(id) ?? null }));
      const done = await db`
        update crm_leads l set data = l.data || jsonb_build_object('close', x.close), writer = 'server'
        from jsonb_to_recordset(${db.json(rows as never)}::jsonb) as x(id text, close jsonb, old jsonb)
        where l.id = x.id and (l.data -> 'close') is not distinct from x.old
        returning l.id`;
      run.written += done.length;
      run.changedMeanwhile += toWrite.length - done.length;
      await db`
        update crm_close_leads c set snapshot = c.snapshot || jsonb_build_object('close', x.close)
        from jsonb_to_recordset(${db.json(rows.map((r) => ({ lead_id: r.id, close: r.close })) as never)}::jsonb) as x(lead_id text, close jsonb)
        where c.lead_id = x.lead_id and c.close_id = x.close ->> 'id' and c.snapshot is not null`;
    } else if (dry) {
      run.written += toWrite.length;
    }
    if (dry) break;
    cursor = { ...cursor, ...nextCopyCursor(cursor, page.data, page.has_more) };
  }
  if (!dry) {
    cursor = { ...cursor, read: cursor.read + run.read, written: cursor.written + run.written, current: cursor.current + run.current, changedMeanwhile: cursor.changedMeanwhile + run.changedMeanwhile };
    await saveState("copy", cursor);
  }
  return { kind: "copy" as const, dry, thisCall: run, total: cursor, done: cursor.done };
}

async function callsOf(closeId: string): Promise<CloseCall[]> {
  const out: CloseCall[] = [];
  for (let skip = 0; ; skip += CALL_PAGE) {
    const page = await closeGet<{ data: CloseCall[]; has_more: boolean }>("activity/call/", {
      lead_id: closeId,
      _fields: "id,disposition,activity_at,date_created",
      _limit: String(CALL_PAGE),
      _skip: String(skip),
    });
    out.push(...page.data);
    if (!page.has_more || !page.data.length) return out;
  }
}

/** Up to `limit` leads' Close call history (leads arrived in the last 30 days, already evaluated). */
export async function callsBatch(limit: number, dry: boolean) {
  const started = Date.now();
  const db = crmDb();
  let cursor = await readState<CallsCursor>("calls", { after: "", done: false, read: 0, newerCall: 0 });
  const run = { read: 0, newerCall: 0, atOrAfterArrival: 0 };
  const leads = cursor.done
    ? []
    : await db<{ lead_id: string; arrived_at: Date; connected_at: Date | null; close_ids: string[] }[]>`
        select e.lead_id, e.arrived_at, e.connected_at, array_agg(c.close_id order by c.close_id) as close_ids
        from crm_engine_leads e join crm_close_leads c on c.lead_id = e.lead_id
        where e.evaluated_at is not null and e.arrived_at > now() - interval '30 days' and e.lead_id > ${cursor.after}
        group by e.lead_id, e.arrived_at, e.connected_at
        order by e.lead_id limit ${limit}`;
  let last = cursor.after;
  let cut = false;
  for (const lead of leads) {
    if (Date.now() - started > BUDGET_MS) {
      cut = true;
      break;
    }
    const calls = (await Promise.all(lead.close_ids.map(callsOf))).flat();
    run.read++;
    last = lead.lead_id;
    const at = lastAnsweredCloseCall(calls);
    if (at === null || (lead.connected_at && lead.connected_at.getTime() >= at)) continue;
    run.newerCall++;
    if (at >= lead.arrived_at.getTime()) run.atOrAfterArrival++;
    if (dry) continue;
    await db.begin(async (tx) => {
      await setLocalTimeouts(tx);
      // The engine's own lock: an evaluation running now can't overwrite this with the connected_at it read before.
      await tx`select pg_advisory_xact_lock(${LEAD_LOCK}, hashtext(${lead.lead_id}))`;
      await tx`
        update crm_engine_leads set connected_at = greatest(coalesce(connected_at, '-infinity'), ${new Date(at).toISOString()}::timestamptz)
        where lead_id = ${lead.lead_id}`;
      await tx`
        insert into crm_engine_dirty as d (lead_id) values (${lead.lead_id})
        on conflict (lead_id) do update set marked_at = least(d.marked_at, excluded.marked_at)`;
    });
  }
  const [{ left }] = (await db`
    select count(*)::int as left from crm_engine_leads
    where evaluated_at is not null and arrived_at > now() - interval '30 days' and lead_id > ${last}
      and exists (select 1 from crm_close_leads c where c.lead_id = crm_engine_leads.lead_id)`) as unknown as [{ left: number }];
  if (!dry) {
    cursor = { after: last, done: !cut && leads.length < limit, read: cursor.read + run.read, newerCall: cursor.newerCall + run.newerCall };
    await saveState("calls", cursor);
  }
  return { kind: "calls" as const, dry, thisCall: run, total: cursor, leadsLeft: dry ? null : left, done: cursor.done };
}

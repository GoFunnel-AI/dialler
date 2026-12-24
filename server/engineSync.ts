/**
 * The list engine's sender: sends the outbox (crm_engine_outbox) to the GoFunnel dialer, outside any transaction,
 * with the engine's own key (GOFUNNEL_ENGINE_API_KEY). The rules are in ./engineSyncPlan.ts (plan §5.5).
 *
 * Runs only in `live` mode with CRM_DIALER_SENDS=1 (server/engineRun.ts checks), and only for lists with
 * `sync_enabled` and a GoFunnel list id. Each batch first takes a slot of the write counter (8 a minute), and its
 * rows are saved as `sending` with their Idempotency-Key BEFORE the request, so nothing is ever sent twice under
 * two keys.
 *
 * Also, before sending: members of a list whose sends were just switched on (cutover, §4.5 step 3) that were never
 * sent get their add queued here.
 */

import type postgres from "postgres";
import type { ListId } from "../src/lib/engine/lists.js";
import { crmDb } from "./crmDb.js";
import { text } from "./engineFacts.js";
import { phoneKey, type EngineList } from "./engineRunPlan.js";
import {
  addContacts,
  alreadyOnListToRedo,
  keyPrefix,
  MAX_ATTEMPTS,
  slotLimit,
  contactFor,
  decide,
  planSends,
  readAddAnswer,
  SEND_TIMEOUT_MS,
  type Batch,
  type DialerContact,
  type OutboxRow,
  type OutboxState,
} from "./engineSyncPlan.js";
import { gofunnelRest } from "./gofunnel.js";
import { env } from "./http.js";

/** Members queued per run when a list's sends are switched on. */
const RECONCILE_LIMIT = 1000;
const OPEN_ROWS_LIMIT = 3000;
/** Don't start a request with less time than this left. */
const MIN_SEND_WINDOW_MS = 15_000;

export interface SendResult {
  skipped?: string;
  queued: number;
  batches: { op: string; listId: string; size: number; key: string; outcome: string }[];
  cancelled: number;
  shared: number;
  /** Out of write slots this minute. */
  capped: boolean;
}

type Db = postgres.Sql;
type Body = { error?: { code?: string; message?: string } };

/** Members on sending lists that were never sent (switched on after they joined): queue their add. */
async function reconcile(db: Db, sendable: ListId[]): Promise<number> {
  if (!sendable.length) return 0;
  const candidates = await db<{ id: number; list_id: ListId; phone10: string; lead_id: string }[]>`
    select m.id, m.list_id, m.phone10, m.lead_id from crm_engine_members m
    where m.exited_at is null and m.dialer_status is null and m.phone10 is not null and m.list_id = any(${sendable}::text[])
    order by m.id limit ${RECONCILE_LIMIT}`;
  if (!candidates.length) return 0;
  const inDialer = await db<{ list_id: string; phone10: string }[]>`
    select list_id, phone10 from crm_engine_members
    where exited_at is null and dialer_status in ('in_dialer', 'pending')
      and list_id = any(${sendable}::text[]) and phone10 = any(${[...new Set(candidates.map((c) => c.phone10))]}::text[])`;
  const taken = new Set(inDialer.map((r) => phoneKey(r.list_id, r.phone10)));
  const send: number[] = [];
  const shared: number[] = [];
  for (const c of candidates) {
    const key = phoneKey(c.list_id, c.phone10);
    if (taken.has(key)) shared.push(c.id);
    else {
      taken.add(key);
      send.push(c.id);
    }
  }
  if (shared.length) {
    await db`
      update crm_engine_members set dialer_status = 'in_dialer', dialer_reason = 'same phone as another lead on this list'
      where id = any(${shared}::bigint[]) and dialer_status is null and exited_at is null`;
  }
  if (!send.length) return 0;
  const queued = await db`
    with u as (
      update crm_engine_members set dialer_status = 'pending'
      where id = any(${send}::bigint[]) and dialer_status is null and exited_at is null
      returning id, phone10
    )
    insert into crm_engine_outbox (member_id, op, phone10) select id, 'add', phone10 from u
    returning id`;
  return queued.length;
}

/**
 * One slot of the write counter (engineSyncPlan.takeSlot): a rolling 60-second window, by the database's clock, in
 * ONE conditional UPDATE. `limit` is 8 for Urgent and 6 for everything else (2 kept for Urgent).
 */
async function takeWriteSlot(db: Db, limit: number): Promise<boolean> {
  const rows = await db`
    update crm_sync_state s set
      data = jsonb_build_object('sent',
        coalesce((select jsonb_agg(t) from jsonb_array_elements_text(case when jsonb_typeof(s.data -> 'sent') = 'array' then s.data -> 'sent' else '[]'::jsonb end) t
                  where t::timestamptz > now() - interval '60 seconds'), '[]'::jsonb)
        || jsonb_build_array(to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))),
      updated_at = now()
    where s.name = 'engine-writes'
      and (select count(*) from jsonb_array_elements_text(case when jsonb_typeof(s.data -> 'sent') = 'array' then s.data -> 'sent' else '[]'::jsonb end) t
           where t::timestamptz > now() - interval '60 seconds') < ${limit}
    returning s.name`;
  return rows.length > 0;
}

/** Engine transactions give up rather than hang (a lock, a slow statement): the work is tried again later. */
export async function setLocalTimeouts(tx: postgres.TransactionSql): Promise<void> {
  await tx`select set_config('statement_timeout', '20s', true), set_config('lock_timeout', '10s', true)`;
}

/**
 * Lists switched off (sync_enabled false) while live: the engine takes its people off them (a rollback never
 * strands anyone in the dialer). Adds not sent yet are cancelled; everyone the dialer may have gets a remove.
 */
async function drain(db: Db, off: ListId[]): Promise<number> {
  if (!off.length) return 0;
  await db`
    with c as (
      update crm_engine_outbox o set state = 'cancelled', last_error = 'the list was switched off', updated_at = now()
      from crm_engine_members m
      where m.id = o.member_id and m.exited_at is null and m.list_id = any(${off}::text[])
        and o.op = 'add' and o.state in ('pending', 'failed')
      returning o.member_id, o.attempts
    )
    update crm_engine_members set dialer_status = null
    where id in (select member_id from c where attempts = 0) and dialer_status = 'pending'`;
  const queued = await db`
    insert into crm_engine_outbox (member_id, op, phone10, after_outbox_id)
    select m.id, 'remove', m.phone10,
      (select o.id from crm_engine_outbox o where o.member_id = m.id and o.op = 'add' and o.state = 'sending' order by o.id desc limit 1)
    from crm_engine_members m
    where m.exited_at is null and m.list_id = any(${off}::text[]) and m.phone10 is not null
      and m.dialer_status in ('in_dialer', 'pending', 'failed')
      and not exists (select 1 from crm_engine_outbox r where r.member_id = m.id and r.op = 'remove' and r.state in ('pending', 'sending', 'failed'))
    order by m.id limit ${RECONCILE_LIMIT}
    returning id`;
  return queued.length;
}

/** An add whose remove failed for good (out of tries) can never go: cancelled, and its member says why. */
async function cancelBlockedAdds(db: Db): Promise<number> {
  const rows = await db`
    with c as (
      update crm_engine_outbox o set state = 'cancelled', last_error = 'the remove it waited for failed', updated_at = now()
      from crm_engine_outbox a
      where a.id = o.after_outbox_id and a.state = 'failed' and a.attempts >= ${MAX_ATTEMPTS}
        and o.op = 'add' and o.state in ('pending', 'failed')
      returning o.member_id
    )
    update crm_engine_members m set dialer_status = 'failed',
      dialer_reason = 'Could not take this number off the list before it, so it was not added. Tried again when the lead changes.'
    where m.id in (select member_id from c) and m.exited_at is null
    returning m.id`;
  return rows.length;
}

/** `request`: the exact JSON this row's person was first sent as (text, so not even the key order changes). */
type OpenRow = OutboxRow & { readded: boolean; lead_id: string; request: string | null };

/**
 * Rows that can go now (review M1): adds on sending lists, removes on lists with a GoFunnel list id, and only once
 * the row they wait for is done or cancelled (or already in flight); plus stale adds, to cancel. Rows that can't
 * go never fill the window, so they can't stall the ones that can.
 */
async function openRows(db: Db, sendable: ListId[], removable: ListId[]): Promise<OpenRow[]> {
  return db`
    select o.id::int as id, o.member_id::int as member_id, o.op, o.phone10, o.after_outbox_id::int as after_outbox_id, o.batch_key,
      o.state, o.attempts, m.list_id, m.lead_id, (m.exited_at is not null) as member_exited,
      coalesce((o.result ->> 'readd')::boolean, false) as readded, o.result ->> 'request' as request
    from crm_engine_outbox o join crm_engine_members m on m.id = o.member_id
    where o.state in ('pending', 'sending', 'failed') and o.next_attempt_at <= now()
      and (
        (o.op = 'add' and m.exited_at is not null and o.state <> 'sending')
        or (
          ((o.op = 'add' and m.list_id = any(${sendable}::text[])) or (o.op = 'remove' and m.list_id = any(${removable}::text[])))
          and (o.after_outbox_id is null or o.state = 'sending'
               or exists (select 1 from crm_engine_outbox a where a.id = o.after_outbox_id and a.state in ('done', 'cancelled')))
        )
      )
    order by o.id limit ${OPEN_ROWS_LIMIT}`;
}

async function contactsFor(db: Db, ids: number[]) {
  const rows = await db<{
    id: number; lead_id: string; phone10: string; lead_name: string | null; contact_name: string | null; email: string | null;
    close_source: unknown; source_detail: string | null; opted_into: string | null; path: string | null;
  }[]>`
    select o.id::int as id, m.lead_id, o.phone10, l.data ->> 'name' as lead_name, c.name as contact_name, c.email,
      l.data -> 'close' -> 'source' as close_source, l.data ->> 'sourceDetail' as source_detail, e.opted_into, e.path
    from crm_engine_outbox o
    join crm_engine_members m on m.id = o.member_id
    left join crm_leads l on l.id = m.lead_id
    left join crm_engine_leads e on e.lead_id = m.lead_id
    left join lateral (
      select x.data ->> 'name' as name, x.data ->> 'email' as email from crm_contacts x
      where x.lead_id = m.lead_id and x.phone10 = o.phone10 order by x.id limit 1
    ) c on true
    where o.id = any(${ids}::bigint[])`;
  return new Map(
    rows.map((r) => [
      r.id,
      contactFor({
        leadId: r.lead_id,
        phone10: r.phone10,
        leadName: r.lead_name ?? "",
        contactName: r.contact_name ?? "",
        email: r.email ?? "",
        source: text(r.close_source as never) || r.source_detail,
        optedInto: r.opted_into,
        path: r.path,
      }),
    ]),
  );
}

/** Earlier memberships on this list whose phone may still be in the dialer (left, and never confirmed removed). */
async function stalePhones(db: Db, listId: ListId, phones: string[], memberIds: number[]): Promise<Set<string>> {
  const rows = await db<{ phone10: string }[]>`
    select distinct phone10 from crm_engine_members
    where list_id = ${listId} and phone10 = any(${phones}::text[]) and exited_at is not null
      and dialer_status in ('in_dialer', 'pending', 'failed') and not (id = any(${memberIds}::bigint[]))`;
  return new Set(rows.map((r) => r.phone10));
}

const short = (s: string) => s.slice(0, 2000);

function savedContact(text: string | null | undefined): DialerContact | undefined {
  if (!text) return undefined;
  try {
    return JSON.parse(text) as DialerContact;
  } catch {
    return undefined;
  }
}

async function sendBatch(db: Db, batch: Batch, list: EngineList, rows: Map<number, OpenRow>, deadline: number): Promise<string> {
  const ids = batch.rows.map((r) => r.id);
  const attempts = Math.max(...batch.rows.map((r) => r.attempts)) + 1;
  const path = `/lists/${encodeURIComponent(list.gf_list_id!)}/contacts${batch.op === "remove" ? "/remove" : ""}`;
  // An add resent with its key goes out EXACTLY as first sent (saved per row in result.request), never rebuilt from
  // data that changed since: a different body would be a 422, a new key, and a second copy (review M3).
  const contacts =
    batch.op === "add"
      ? addContacts(batch.rows, new Map(batch.rows.map((r) => [r.id, savedContact(rows.get(r.id)?.request)])), batch.resend ? new Map() : await contactsFor(db, ids))
      : null;
  const body = batch.op === "remove" ? { phones: [...new Set(batch.rows.map((r) => `+1${r.phone10}`))] } : { contacts: contacts! };
  if (contacts?.some((c) => !c)) {
    // A resend whose saved body is gone (sent before bodies were saved): rebuild, under a new key.
    await db`update crm_engine_outbox set state = 'pending', batch_key = null, updated_at = now() where id = any(${ids}::bigint[])`;
    return "re-forming (no saved body)";
  }
  // Saved before the request: the key, the try, "sending", and each person's exact request.
  const saves = batch.rows.map((r, i) => ({ id: r.id, request: contacts ? JSON.stringify(contacts[i]) : null }));
  await db`
    update crm_engine_outbox o set state = 'sending', batch_key = ${batch.key}, attempts = o.attempts + 1, updated_at = now(),
      result = case when x.request is null then o.result else coalesce(o.result, '{}'::jsonb) || jsonb_build_object('request', x.request) end
    from jsonb_to_recordset(${db.json(saves as never)}::jsonb) as x(id bigint, request text)
    where o.id = x.id`;

  let status: number | null = null;
  let retryAfter: number | null | undefined = null;
  let answer: unknown = null;
  let error: string | null = null;
  try {
    const res = await gofunnelRest<Body>("POST", path, body, {
      key: "engine",
      idempotencyKey: batch.key,
      timeoutMs: Math.max(5_000, Math.min(SEND_TIMEOUT_MS, deadline - Date.now())),
    });
    status = res.status;
    retryAfter = res.retryAfter;
    answer = res.body;
    if (res.body?.error) error = res.body.error.message ?? res.body.error.code ?? `The dialer answered ${res.status}.`;
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
  }

  const now = Date.now();
  const d = decide(status, retryAfter, attempts, now);
  const at = (t: number) => new Date(t).toISOString();
  if (d.kind === "wait" || d.kind === "in_flight") {
    await db`update crm_engine_outbox set next_attempt_at = ${at(d.nextAttemptAt)}, last_error = ${short(error ?? d.kind)}, updated_at = now() where id = any(${ids}::bigint[])`;
    return d.kind;
  }
  if (d.kind === "retry") {
    await db`
      update crm_engine_outbox set state = 'pending', batch_key = null, next_attempt_at = ${at(d.nextAttemptAt)}, last_error = ${short(error ?? `answered ${status}`)}, updated_at = now()
      where id = any(${ids}::bigint[])`;
    return `retry (${status})`;
  }
  if (d.kind === "failed") {
    await db`
      update crm_engine_outbox set state = 'failed', batch_key = null, next_attempt_at = ${at(d.nextAttemptAt)}, last_error = ${short(error ?? `answered ${status}`)}, updated_at = now()
      where id = any(${ids}::bigint[])`;
    if (batch.op === "add") {
      await db`
        update crm_engine_members set dialer_status = 'failed', dialer_reason = ${(error ?? `answered ${status}`).slice(0, 500)}
        where id = any(${batch.rows.map((r) => r.member_id)}::bigint[]) and dialer_status = 'pending'`;
    }
    return `failed (${status ?? "no answer"})`;
  }

  // Done.
  if (batch.op === "remove") {
    const removed = batch.rows.map((r) => ({ member_id: r.member_id, phone10: r.phone10 }));
    await db.begin(async (tx) => {
      await setLocalTimeouts(tx);
      await tx`update crm_engine_outbox set state = 'done', result = ${tx.json(answer as never)}, last_error = null, updated_at = now() where id = any(${ids}::bigint[])`;
      // Left the list: removed. Still on it with that number (its list was switched off): not in the dialer any
      // more, so it is added again if the list is switched back on. A member whose number changed keeps its status.
      await tx`
        update crm_engine_members m set dialer_status = case when m.exited_at is not null then 'removed' else null end
        from jsonb_to_recordset(${tx.json(removed as never)}::jsonb) as x(member_id bigint, phone10 text)
        where m.id = x.member_id and (m.exited_at is not null or m.phone10 = x.phone10)
          and not exists (select 1 from crm_engine_outbox a where a.member_id = m.id and a.op = 'add' and a.state in ('pending', 'sending', 'failed'))`;
    });
    return "done";
  }

  const { outcomes, alreadyOnList } = readAddAnswer(answer, batch.rows.length);
  const people = batch.rows.map((r, i) => ({ row: r, outcome: outcomes[i]! }));
  const stale = alreadyOnList
    ? await stalePhones(db, batch.listId, batch.rows.map((r) => r.phone10!), batch.rows.map((r) => r.member_id))
    : new Set<string>();
  const redo = new Set(
    alreadyOnListToRedo(
      people.map((p, i) => ({ index: i, inDialer: p.outcome.status === "in_dialer", stale: stale.has(p.row.phone10!), readded: rows.get(p.row.id)?.readded ?? false })),
      alreadyOnList,
    ),
  );
  if (alreadyOnList && !redo.size) console.warn("[engine-sync]", batch.key, `${alreadyOnList} already on the list; can't tell which, left as they are`);

  await db.begin(async (tx) => {
    await setLocalTimeouts(tx);
    for (const [i, p] of people.entries()) {
      const result = { status: p.outcome.status, reason: p.outcome.reason, ...(redo.has(i) ? { already_on_list: true } : {}) };
      await tx`update crm_engine_outbox set state = 'done', result = ${tx.json(result as never)}, last_error = null, updated_at = now() where id = ${p.row.id}`;
      await tx`
        update crm_engine_members set dialer_status = ${p.outcome.status}, dialer_reason = ${p.outcome.reason}
        where id = ${p.row.member_id} and dialer_status in ('pending', 'failed')`;
      if (redo.has(i)) {
        // An old copy was on the list: take it off, then add this membership again (§5.5).
        const [remove] = await tx<{ id: number }[]>`
          insert into crm_engine_outbox (member_id, op, phone10) values (${p.row.member_id}, 'remove', ${p.row.phone10}) returning id::int as id`;
        await tx`
          insert into crm_engine_outbox (member_id, op, phone10, after_outbox_id, result)
          values (${p.row.member_id}, 'add', ${p.row.phone10}, ${remove!.id}, ${tx.json({ readd: true })})`;
        await tx`update crm_engine_members set dialer_status = 'pending', dialer_reason = 'already on the list: re-adding' where id = ${p.row.member_id} and exited_at is null`;
      }
    }
  });
  return `done (${outcomes.filter((o) => o.status === "in_dialer").length} in, ${outcomes.filter((o) => o.status === "not_in_dialer").length} held${redo.size ? `, ${redo.size} re-adding` : ""})`;
}

/** Sends what is due, until `deadline` or the write counter runs out. */
export async function sendOutbox(
  lists: ReadonlyMap<ListId, EngineList>,
  sendable: ReadonlySet<ListId>,
  removable: ReadonlySet<ListId>,
  deadline: number,
): Promise<SendResult> {
  const result: SendResult = { queued: 0, batches: [], cancelled: 0, shared: 0, capped: false };
  if (!env("GOFUNNEL_ENGINE_API_KEY")) return { ...result, skipped: "GOFUNNEL_ENGINE_API_KEY is not set" };
  if (!removable.size) return { ...result, skipped: "no list has a GoFunnel list id" };
  const db = crmDb();
  result.queued = await reconcile(db, [...sendable]);
  result.queued += await drain(db, [...removable].filter((l) => !sendable.has(l)));
  result.cancelled += await cancelBlockedAdds(db);
  const sortOf = new Map([...lists.values()].map((l) => [l.list_id, l.sort]));
  const prefix = keyPrefix(process.env.VERCEL_ENV);

  while (Date.now() < deadline - MIN_SEND_WINDOW_MS) {
    const rows = await openRows(db, [...sendable], [...removable]);
    if (!rows.length) break;
    const afterIds = [...new Set(rows.map((r) => r.after_outbox_id).filter((x): x is number => x !== null))];
    const afterStates = new Map<number, OutboxState>();
    if (afterIds.length) {
      for (const r of await db<{ id: number; state: OutboxState }[]>`select id::int as id, state from crm_engine_outbox where id = any(${afterIds}::bigint[])`) {
        afterStates.set(r.id, r.state);
      }
    }
    const removePhones = [...new Set(rows.filter((r) => r.op === "remove" && r.phone10).map((r) => r.phone10!))];
    const activeInDialer = new Map<string, number[]>();
    if (removePhones.length) {
      for (const r of await db<{ id: number; list_id: string; phone10: string }[]>`
        select id::int as id, list_id, phone10 from crm_engine_members
        where exited_at is null and dialer_status in ('in_dialer', 'pending') and phone10 = any(${removePhones}::text[])`) {
        const key = phoneKey(r.list_id, r.phone10);
        activeInDialer.set(key, [...(activeInDialer.get(key) ?? []), r.id]);
      }
    }
    const plan = planSends(rows, { afterStates, sendableLists: sendable, removableLists: removable, sortOf, activeInDialer, keyPrefix: prefix });

    if (plan.cancel.length) {
      const done = await db<{ member_id: number; op: string }[]>`
        update crm_engine_outbox o set state = 'cancelled', last_error = x.reason, updated_at = now()
        from jsonb_to_recordset(${db.json(plan.cancel as never)}::jsonb) as x(id bigint, reason text)
        where o.id = x.id and o.state in ('pending', 'failed')
        returning o.member_id::int as member_id, o.op`;
      // A left member whose add never went, or whose phone stays for another lead: no longer the engine's in the dialer.
      const members = done.map((d) => d.member_id);
      if (members.length) {
        await db`
          update crm_engine_members set dialer_status = case when dialer_status = 'in_dialer' then 'removed' else null end
          where id = any(${members}::bigint[]) and exited_at is not null and dialer_status in ('pending', 'failed', 'in_dialer')`;
      }
      result.cancelled += done.length;
    }
    if (plan.shared.length) {
      const done = await db<{ member_id: number }[]>`
        update crm_engine_outbox set state = 'done', result = '{"status":"in_dialer","reason":"shared phone"}'::jsonb, updated_at = now()
        where id = any(${plan.shared}::bigint[]) and state in ('pending', 'failed') returning member_id::int as member_id`;
      await db`
        update crm_engine_members set dialer_status = 'in_dialer', dialer_reason = 'same phone as another lead on this list'
        where id = any(${done.map((d) => d.member_id)}::bigint[]) and dialer_status in ('pending', 'failed')`;
      result.shared += done.length;
    }
    const batch = plan.batches[0];
    if (!batch) break;
    if (!(await takeWriteSlot(db, slotLimit(batch.urgent)))) {
      result.capped = true;
      break;
    }
    const byId = new Map(rows.map((r) => [r.id, r]));
    const outcome = await sendBatch(db, batch, lists.get(batch.listId)!, byId, deadline);
    result.batches.push({ op: batch.op, listId: batch.listId, size: batch.rows.length, key: batch.key, outcome });
  }
  return result;
}

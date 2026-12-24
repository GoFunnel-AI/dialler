/**
 * The list engine's tick (plan §5.1), run every minute by api/engine/tick.ts:
 *
 * 1. Drain the change marks: `delete … where lead_id in (select … for update skip locked) returning`, so a mark
 *    made while this runs is never lost (it is a new row, taken next minute).
 * 2. Add the leads that are due (`next_due_at <= now()`: a time boundary such as Urgent's 3 minutes).
 * 3. Safety sweep: leads whose crm_* rows changed since the last sweep (an `updated_at` watermark per table in
 *    crm_sync_state 'engine-tick'). A capture trigger gives up on its mark after 1 s of lock wait, so a mark can be
 *    dropped; this catches it within a few minutes. Bounded per run.
 * 4. Evaluate each lead in its own short transaction under `pg_advisory_xact_lock(7160421, hashtext(lead_id))`:
 *    the facts builder (engineFacts.ts), the rules (src/lib/engine), then memberships and outbox rows
 *    (engineRunPlan.ts).
 * 5. Live mode only: send the outbox, outside any transaction (engineSync.ts).
 *
 * Switches: CRM_ENGINE = off (default: the tick does nothing) | shadow (evaluate and write memberships, never
 * send) | live (also send, with CRM_DIALER_SENDS=1, for lists with sync_enabled).
 *
 * One tick at a time: a run holds `busyUntil` in crm_sync_state 'engine-tick' (like the Close sync). Leads it
 * drained or swept but didn't get to are marked again for the next tick.
 */

import type postgres from "postgres";
import { evaluate } from "../src/lib/engine/evaluate.js";
import type { ListId } from "../src/lib/engine/lists.js";
import { crmDb } from "./crmDb.js";
import { dialerSendsOn } from "./dialerSends.js";
import { buildFacts, engineLeadRow, type CachedLead, type LeadRows } from "./engineFacts.js";
import { engineMode, membersForEvaluate, phoneKey, planLeadWrites, sendable, type ActiveMember, type EngineList, type EngineMode, type OpenOutbox } from "./engineRunPlan.js";
import { sendOutbox, setLocalTimeouts, type SendResult } from "./engineSync.js";

const STATE_NAME = "engine-tick";
/** The advisory lock class of the engine's per-lead lock (plan §5.1). */
export const LEAD_LOCK = 7_160_421;
const DRAIN_LIMIT = 300;
const DUE_LIMIT = 300;
/** Changed rows looked at per table per sweep. */
const SWEEP_LIMIT = 200;
/** The sweep trails the clock: a write that committed late (its updated_at is its transaction's start) is still seen. */
const SWEEP_LAG = "2 minutes";
const SWEEP_TABLES = ["crm_leads", "crm_contacts", "crm_opportunities", "crm_activities"] as const;
/** Evaluations stop starting after this; the rest of the run sends. */
const EVALUATE_BUDGET_MS = 55_000;
/** The function's limit is 120 s (vercel.json). */
const RUN_BUDGET_MS = 105_000;
const MAX_RUN_MS = 120_000;
const CONCURRENCY = 3;
const INBOUND_EVENTS_KEEP = "14 days";

type Tx = postgres.TransactionSql;
type Watermark = { at: string; id: string };

interface TickState {
  busyUntil?: string;
  sweep?: Partial<Record<(typeof SWEEP_TABLES)[number], Watermark>>;
  lastRun?: unknown;
}

export interface TickResult {
  mode: EngineMode;
  busy?: boolean;
  drained: number;
  due: number;
  swept: number;
  evaluated: number;
  changed: number;
  entered: number;
  exited: number;
  failed: number;
  remarked: number;
  sends?: SendResult;
  seconds: number;
}

const BACKOFF_BASE_S = 60;
const MAX_BACKOFF_S = 3600;
/** A lead whose evaluation failed `failures` times in a row is looked at again after this many seconds: 1, 2, 4 … 60 minutes. */
export function failureBackoffSeconds(failures: number): number {
  return Math.min(MAX_BACKOFF_S, BACKOFF_BASE_S * 2 ** Math.max(0, failures - 1));
}

export async function readLists(db: postgres.Sql | Tx): Promise<Map<ListId, EngineList>> {
  const rows = await db<EngineList[]>`select list_id, gf_campaign_id, gf_list_id, dialed, sync_enabled, sort from crm_engine_lists`;
  return new Map(rows.map((r) => [r.list_id, r]));
}

export interface Loaded {
  lead: LeadRows["lead"];
  contacts: LeadRows["contacts"];
  sets: LeadRows["sets"];
  calls: (string | null)[];
  cached: CachedLead | null;
  close_links: { total: number; live: number };
  members: ActiveMember[];
  open_outbox: OpenOutbox[];
}

/** Everything one evaluation reads, in one round trip. */
async function load(tx: Tx, leadId: string): Promise<Loaded> {
  const [row] = await tx<Loaded[]>`
    select
      (select jsonb_build_object('createdAt', data -> 'createdAt', 'status', data -> 'status', 'dnc', data -> 'dnc', 'close', data -> 'close',
        'sourceDetail', data -> 'sourceDetail', 'campaignName', data -> 'campaignName', 'preCallDisposition', data -> 'preCallDisposition',
        'preCallDispositionAt', data -> 'preCallDispositionAt', 'nurtureClaimedBy', data -> 'nurtureClaimedBy',
        'nurtureClaimedUntil', data -> 'nurtureClaimedUntil', 'nurtureTaggedAt', data -> 'nurtureTaggedAt')
       from crm_leads where id = ${leadId}) as lead,
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'phone', data -> 'phone') order by id)
       from crm_contacts where lead_id = ${leadId}), '[]'::jsonb) as contacts,
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'status', data -> 'status', 'bookedVia', data -> 'bookedVia',
         'setAt', data -> 'setAt', 'demoAt', data -> 'demoAt'))
       from crm_opportunities where lead_id = ${leadId}), '[]'::jsonb) as sets,
      coalesce((select jsonb_agg(data ->> 'at')
       from crm_activities where lead_id = ${leadId} and data ->> 'kind' = 'call' and data ->> 'outcome' = 'answered'), '[]'::jsonb) as calls,
      (select jsonb_build_object('evaluated_at', evaluated_at, 'webinar_joined_at', webinar_joined_at, 'connected_at', connected_at, 'claimed_by', claimed_by, 'close_seen_at', close_seen_at,
         'returned_at', returned_at)
       from crm_engine_leads where lead_id = ${leadId}) as cached,
      (select jsonb_build_object('total', count(*), 'live', count(*) filter (where lead_id = ${leadId} and deleted_at is null))
       from crm_close_leads where lead_id = ${leadId} or merged_from_lead_id = ${leadId}) as close_links,
      coalesce((select jsonb_agg(jsonb_build_object('id', id, 'list_id', list_id, 'phone10', phone10, 'dialer_status', dialer_status))
       from crm_engine_members where lead_id = ${leadId} and exited_at is null), '[]'::jsonb) as members,
      coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'member_id', o.member_id, 'op', o.op, 'state', o.state, 'list_id', m.list_id))
       from crm_engine_outbox o join crm_engine_members m on m.id = o.member_id
       where m.lead_id = ${leadId} and o.state in ('pending', 'sending', 'failed')), '[]'::jsonb) as open_outbox`;
  return row!;
}

/** The facts and the rules' answer for one lead's loaded rows (pure: no database). */
export function decideLead(leadId: string, data: Loaded, now: number) {
  const built = buildFacts(
    { leadId, lead: data.lead, contacts: data.contacts, sets: data.sets, answeredCalls: data.calls, closeLinks: data.close_links },
    data.cached,
    now,
  );
  const evaluation = evaluate(built.facts, membersForEvaluate(data.members, data.cached?.claimed_by ?? null), now);
  return { built, evaluation };
}

export interface EvalContext {
  mode: EngineMode;
  sendsOn: boolean;
  lists: Map<ListId, EngineList>;
}

/** Evaluates one lead and writes what changed. Returns how many memberships started and ended. */
export async function evaluateLead(leadId: string, ctx: EvalContext): Promise<{ entered: number; exited: number }> {
  return crmDb().begin(async (tx) => {
    await setLocalTimeouts(tx);
    await tx`select pg_advisory_xact_lock(${LEAD_LOCK}, hashtext(${leadId}))`;
    const data = await load(tx, leadId);
    // An id no lead, member or engine row has (e.g. an activity on a lead deleted long ago): nothing to do.
    if (!data.lead && !data.cached && !data.members.length) return { entered: 0, exited: 0 };

    const now = Date.now();
    const { built, evaluation } = decideLead(leadId, data, now);

    const othersInDialer = new Set<string>();
    const phones = [...new Set([built.facts.phone10, ...data.members.map((m) => m.phone10)].filter((p): p is string => !!p))];
    const phoneChanged = data.members.some((m) => m.phone10 !== built.facts.phone10);
    if ((evaluation.enter.length || evaluation.exit.length || phoneChanged) && phones.length) {
      for (const r of await tx<{ list_id: string; phone10: string }[]>`
        select list_id, phone10 from crm_engine_members
        where exited_at is null and lead_id <> ${leadId} and phone10 = any(${phones}::text[]) and dialer_status in ('in_dialer', 'pending')`) {
        othersInDialer.add(phoneKey(r.list_id, r.phone10));
      }
    }
    const plan = planLeadWrites({
      evaluation,
      members: data.members,
      openOutbox: data.open_outbox,
      lists: ctx.lists,
      mode: ctx.mode,
      sendsOn: ctx.sendsOn,
      phone10: built.facts.phone10,
      phoneState: built.phoneState,
      phoneReason: built.phoneReason,
      othersInDialer,
    });

    if (plan.exits.length) {
      await tx`
        update crm_engine_members m set exited_at = now(), exit_reason = x.reason
        from jsonb_to_recordset(${tx.json(plan.exits as never)}::jsonb) as x("memberId" bigint, reason text)
        where m.id = x."memberId" and m.exited_at is null`;
    }
    if (plan.cancelOutbox.length) {
      await tx`
        update crm_engine_outbox set state = 'cancelled', last_error = 'stale add: the member left the list', updated_at = now()
        where id = any(${plan.cancelOutbox}::bigint[]) and state in ('pending', 'failed')`;
      // Their add never reached the dialer and no remove follows: nothing of theirs is in the dialer.
      const removing = new Set(plan.removes.map((r) => r.memberId));
      const cleared = data.open_outbox.filter((o) => plan.cancelOutbox.includes(o.id) && !removing.has(o.member_id)).map((o) => o.member_id);
      if (cleared.length) await tx`update crm_engine_members set dialer_status = null where id = any(${cleared}::bigint[]) and dialer_status in ('pending', 'failed')`;
    }
    const removeIdOf = new Map<number, number>();
    if (plan.removes.length) {
      const rows = await tx<{ id: number; member_id: number }[]>`
        insert into crm_engine_outbox (member_id, op, phone10, after_outbox_id)
        select x."memberId", 'remove', x.phone10, x."afterOutboxId"
        from jsonb_to_recordset(${tx.json(plan.removes as never)}::jsonb) as x("memberId" bigint, phone10 text, "afterOutboxId" bigint)
        returning id::int as id, member_id::int as member_id`;
      for (const r of rows) removeIdOf.set(r.member_id, r.id);
    }
    if (plan.enters.length) {
      const rows = plan.enters.map((e) => ({
        list_id: e.listId,
        phone10: e.phone10,
        due_exit_at: e.dueExitAt === null ? null : new Date(e.dueExitAt).toISOString(),
        dialer_status: e.dialerStatus,
        dialer_reason: e.dialerReason,
      }));
      const made = await tx<{ id: number; list_id: ListId }[]>`
        insert into crm_engine_members (list_id, lead_id, phone10, due_exit_at, dialer_status, dialer_reason)
        select x.list_id, ${leadId}, x.phone10, x.due_exit_at, x.dialer_status, x.dialer_reason
        from jsonb_to_recordset(${tx.json(rows as never)}::jsonb)
          as x(list_id text, phone10 text, due_exit_at timestamptz, dialer_status text, dialer_reason text)
        returning id::int as id, list_id`;
      const adds = plan.enters
        .filter((e) => e.add)
        .map((e) => ({
          member_id: made.find((m) => m.list_id === e.listId)!.id,
          phone10: e.phone10,
          after_outbox_id: e.afterOutboxId ?? (e.afterRemoveOfMember !== null ? (removeIdOf.get(e.afterRemoveOfMember) ?? null) : null),
        }));
      if (adds.length) {
        await tx`
          insert into crm_engine_outbox (member_id, op, phone10, after_outbox_id)
          select x.member_id, 'add', x.phone10, x.after_outbox_id
          from jsonb_to_recordset(${tx.json(adds as never)}::jsonb) as x(member_id bigint, phone10 text, after_outbox_id bigint)`;
      }
    }

    for (const r of plan.rephones) {
      await tx`
        update crm_engine_members set phone10 = ${r.phone10}, dialer_status = ${r.dialerStatus}, dialer_reason = ${r.dialerReason}
        where id = ${r.memberId} and exited_at is null`;
      if (r.add) {
        const after = r.afterOutboxId ?? (r.afterRemoveOfMember !== null ? (removeIdOf.get(r.afterRemoveOfMember) ?? null) : null);
        await tx`insert into crm_engine_outbox (member_id, op, phone10, after_outbox_id) values (${r.memberId}, 'add', ${r.phone10}, ${after})`;
      }
    }

    const row = engineLeadRow(built, evaluation, now);
    await tx`
      insert into crm_engine_leads ${tx(row as never)}
      on conflict (lead_id) do update set ${tx(row as never, Object.keys(row).filter((k) => k !== "lead_id") as never)}, updated_at = now()`;
    return { entered: plan.enters.length + plan.rephones.length, exited: plan.exits.length };
  });
}

/** How long an instant send (the Close webhook's, §5.2) may hold the tick's lock. */
const INSTANT_SEND_MS = 30_000;

/**
 * Which lists the sender may touch, for the tick and the webhook's instant send alike: adds only on sending lists
 * (sync_enabled); removes on every dialed list with a GoFunnel list id, sync_enabled or not, so switching a list
 * off (a rollback) never strands people in the dialer.
 */
export function sendSets(lists: ReadonlyMap<ListId, EngineList>, mode: EngineMode, sendsOn: boolean) {
  const all = [...lists.values()];
  const live = mode === "live" && sendsOn;
  return {
    on: new Set(all.filter((l) => sendable(l, mode, sendsOn)).map((l) => l.list_id)),
    removable: new Set(live ? all.filter((l) => l.dialed && !!l.gf_list_id).map((l) => l.list_id) : []),
  };
}

/**
 * Sends the outbox right away (live mode only), for the Close webhook's new leads (§5.2: "evaluated and sent straight
 * away"). The sender isn't safe to run twice at once, so this takes the tick's own `busyUntil` lock for 30 s, and
 * does nothing while a tick is running (that tick sends it).
 */
export async function sendOutboxNow(lists: Map<ListId, EngineList>, mode: EngineMode, sendsOn: boolean): Promise<SendResult | { busy: true } | null> {
  if (mode !== "live" || !sendsOn) return null;
  const { on, removable } = sendSets(lists, mode, sendsOn);
  if (!removable.size) return null;
  const db = crmDb();
  const started = Date.now();
  const until = new Date(started + INSTANT_SEND_MS).toISOString();
  const [held] = await db`
    update crm_sync_state set data = data || ${db.json({ busyUntil: until })}, updated_at = now()
    where name = ${STATE_NAME} and coalesce((data ->> 'busyUntil')::timestamptz, '-infinity') < now()
    returning name`;
  if (!held) return { busy: true };
  try {
    return await sendOutbox(lists, on, removable, started + INSTANT_SEND_MS - 2_000);
  } finally {
    await db`
      update crm_sync_state set data = data - 'busyUntil', updated_at = now()
      where name = ${STATE_NAME} and data ->> 'busyUntil' = ${until}`;
  }
}

/** Changed crm_* rows since the watermarks: their lead ids, and the watermarks to save. */
async function sweep(db: postgres.Sql, marks: TickState["sweep"]): Promise<{ leads: string[]; marks: NonNullable<TickState["sweep"]> }> {
  const next: NonNullable<TickState["sweep"]> = { ...marks };
  const leads = new Set<string>();
  for (const table of SWEEP_TABLES) {
    const mark = marks?.[table];
    if (!mark) {
      // First run: start from now (go-live marks every lead itself, api/engine/bootstrap.ts).
      const [start] = await db<{ at: string }[]>`select (now() - ${SWEEP_LAG}::interval)::text as at`;
      next[table] = { at: start!.at, id: "" };
      continue;
    }
    const leadCol = table === "crm_leads" ? db`id` : db`lead_id`;
    const rows = await db<{ id: string; lead: string | null; at: string }[]>`
      select id, ${leadCol} as lead, updated_at::text as at from ${db(table)}
      where (updated_at, id) > (${mark.at}::timestamptz, ${mark.id}) and updated_at <= now() - ${SWEEP_LAG}::interval
      order by updated_at, id limit ${SWEEP_LIMIT}`;
    for (const r of rows) if (r.lead) leads.add(r.lead);
    const last = rows[rows.length - 1];
    if (last) next[table] = { at: last.at, id: last.id };
  }
  return { leads: [...leads], marks: next };
}

async function inParallel<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await work(items[next++]!);
    }),
  );
}

export async function runEngineTick(): Promise<TickResult> {
  const started = Date.now();
  const mode = engineMode(process.env.CRM_ENGINE);
  const result: TickResult = { mode, drained: 0, due: 0, swept: 0, evaluated: 0, changed: 0, entered: 0, exited: 0, failed: 0, remarked: 0, seconds: 0 };
  if (mode === "off") return result;

  const db = crmDb();
  const busy = { busyUntil: new Date(started + MAX_RUN_MS).toISOString() };
  const [held] = await db<{ data: TickState }[]>`
    insert into crm_sync_state as s (name, data, updated_at) values (${STATE_NAME}, ${db.json(busy)}, now())
    on conflict (name) do update set data = s.data || excluded.data, updated_at = now()
    where coalesce((s.data ->> 'busyUntil')::timestamptz, '-infinity') < now()
    returning data`;
  if (!held) return { ...result, busy: true };
  const state = held.data;

  let marks = state.sweep;
  try {
    const lists = await readLists(db);
    const sendsOn = dialerSendsOn();

    // Oldest mark first; go-live marks sort last (marked_at = infinity), so new arrivals never wait behind them.
    const drained = await db<{ lead_id: string; marked_at: string }[]>`
      delete from crm_engine_dirty where lead_id in (
        select lead_id from crm_engine_dirty order by marked_at limit ${DRAIN_LIMIT} for update skip locked
      ) returning lead_id, marked_at::text as marked_at`;
    const due = await db<{ lead_id: string }[]>`
      select lead_id from crm_engine_leads where next_due_at <= now() order by next_due_at limit ${DUE_LIMIT}`;
    const swept = await sweep(db, state.sweep);
    marks = swept.marks;
    result.drained = drained.length;
    result.due = due.length;
    result.swept = swept.leads.length;

    const todo = [...new Set([...drained.map((r) => r.lead_id), ...due.map((r) => r.lead_id), ...swept.leads])];
    const leftover = new Set(todo);
    const deadline = started + EVALUATE_BUDGET_MS;
    await inParallel(todo, CONCURRENCY, async (leadId) => {
      if (Date.now() > deadline) return;
      try {
        const r = await evaluateLead(leadId, { mode, sendsOn, lists });
        leftover.delete(leadId);
        result.evaluated++;
        if (r.entered || r.exited) result.changed++;
        result.entered += r.entered;
        result.exited += r.exited;
      } catch (err) {
        result.failed++;
        leftover.delete(leadId);
        console.error("[engine-tick]", leadId, "failed", (err as Error)?.message);
        // Its transaction rolled back: push it back in its own statement, a little longer each time, so one bad
        // lead never takes the due queue's first places every minute.
        await db`
          insert into crm_engine_leads as e (lead_id, fail_count, next_due_at) values (${leadId}, 1, now() + ${failureBackoffSeconds(1)}::int * interval '1 second')
          on conflict (lead_id) do update set fail_count = e.fail_count + 1,
            next_due_at = now() + least(${MAX_BACKOFF_S}::float8, ${BACKOFF_BASE_S}::float8 * power(2, e.fail_count)) * interval '1 second', updated_at = now()`.catch((e) =>
          console.error("[engine-tick]", leadId, "back-off not saved", (e as Error)?.message),
        );
      }
    });
    // Not reached: looked at again next minute (a due lead stays due by itself). Failed ones wait out their back-off.
    if (leftover.size) {
      // Each keeps its place: a go-live mark stays behind real changes.
      const markedAt = new Map(drained.map((d) => [d.lead_id, d.marked_at]));
      const again = await db`
        insert into crm_engine_dirty (lead_id, marked_at)
        select x.lead_id, coalesce(x.marked_at::timestamptz, now())
        from jsonb_to_recordset(${db.json([...leftover].map((id) => ({ lead_id: id, marked_at: markedAt.get(id) ?? null })) as never)}::jsonb) as x(lead_id text, marked_at text)
        on conflict (lead_id) do nothing returning lead_id`;
      result.remarked = again.length;
    }

    if (mode === "live" && sendsOn) {
      const { on, removable } = sendSets(lists, mode, sendsOn);
      result.sends = await sendOutbox(lists, on, removable, started + RUN_BUDGET_MS);
    }
    await db`delete from crm_engine_inbound_events where received_at < now() - ${INBOUND_EVENTS_KEEP}::interval`;
  } finally {
    result.seconds = Math.round((Date.now() - started) / 1000);
    const next: TickState = { sweep: marks, lastRun: { at: new Date(started).toISOString(), ...result } };
    await db`
      update crm_sync_state set data = ${db.json(next as never)}, updated_at = now() where name = ${STATE_NAME}`;
  }
  return result;
}

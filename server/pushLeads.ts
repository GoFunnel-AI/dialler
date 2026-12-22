/**
 * The lead push: referrals and other leads added in the CRM go into the dialer
 * list an admin picks in Settings, so the auto-dialer can call them. Run every
 * minute by the schedule (api/push/leads.ts); the rules are in
 * ./pushLeadsPlan.ts.
 *
 * Where it keeps things (supabase/migrations/20261222150000_crm_pushed_leads.sql):
 * - `crm_sync_state` row "push-leads": the chosen list (`setting`) and what the
 *   last run did (`lastRun`). No list = off: nothing is sent.
 * - `crm_pushed_leads`: one row per lead it has decided about, so each lead is
 *   sent once. Switching pushing on marks every lead already in the CRM
 *   `before`, so picking a list never sends old leads. Changing to another list
 *   sends new leads there and leaves the ones already sent where they are.
 *
 * Both the run and a change of list take the same lock, inside one database
 * transaction, so they never overlap.
 */

import type postgres from "postgres";
import { crmDb } from "./crmDb.js";
import { dialerSendsOn } from "./dialerSends.js";
import { gofunnelTool } from "./gofunnel.js";
import { HttpError } from "./http.js";
import { afterFailure, planPush, readAddAnswer, type Candidate, type PushState } from "./pushLeadsPlan.js";

const STATE_NAME = "push-leads";
/** Any fixed number: the lock only the lead push takes. */
const LOCK_KEY = 7_160_421_002;
/** Stop sending after this long (each add_leads call takes a second or two). */
const SEND_BUDGET_MS = 20_000;
const MAX_SENDS_PER_RUN = 25;
const MAX_CANDIDATES = 500;

export interface PushSetting {
  listId: string;
  listName: string;
  chosenAt: string;
  chosenBy: string;
}

export interface PushRunResult {
  at: string;
  /** False when another run (or a change of list) held the lock: nothing was done. */
  ran: boolean;
  /** False when no list is chosen: nothing was sent. */
  on: boolean;
  listId: string | null;
  sent: number;
  onList: number;
  held: number;
  failed: number;
  /** Leads waiting for a usable phone, or marked Do Not Call. */
  waiting: number;
  /** Leads left for the next run (the time budget ran out, or a send failed). */
  left: number;
  /** Why the run stopped early, in the dialer's words. */
  error?: string;
}

export interface PushDryRun {
  on: boolean;
  listId: string | null;
  wouldSend: { leadId: string; phone10: string }[];
  wouldWait: { leadId: string; reason: string }[];
}

interface StoredState {
  setting?: PushSetting | null;
  lastRun?: PushRunResult;
}

export interface PushStatus {
  setting: PushSetting | null;
  lastRun: PushRunResult | null;
  /** How many leads stand in each state (leads that were here before pushing was switched on are left out). */
  counts: Partial<Record<PushState, number>>;
}

export interface DialerListChoice {
  id: string;
  name: string;
  /** The campaigns that dial this list (empty = none: nobody calls it yet). */
  campaigns: string[];
  members: number;
}

/** Every dial list in the dialer, for the Settings picker. */
export async function dialerLists(): Promise<DialerListChoice[]> {
  const out: DialerListChoice[] = [];
  for (let page = 1; page <= 10; page++) {
    const answer = await gofunnelTool<{ lists?: unknown; hasMore?: unknown }>("list", { entity: "list", pageSize: 100, page });
    for (const raw of Array.isArray(answer.lists) ? answer.lists : []) {
      const l = raw as { id?: unknown; name?: unknown; memberCount?: unknown; campaigns?: { name?: unknown }[] };
      if (typeof l.id !== "string" || !l.id) continue;
      out.push({
        id: l.id,
        name: typeof l.name === "string" && l.name.trim() ? l.name.trim() : "(no name)",
        campaigns: (Array.isArray(l.campaigns) ? l.campaigns : [])
          .map((c) => (typeof c?.name === "string" ? c.name : ""))
          .filter(Boolean),
        members: typeof l.memberCount === "number" ? l.memberCount : 0,
      });
    }
    if (answer.hasMore !== true) break;
  }
  return out;
}

async function readState(tx: postgres.TransactionSql | postgres.Sql): Promise<StoredState> {
  const [row] = await tx<{ data: StoredState }[]>`select data from crm_sync_state where name = ${STATE_NAME}`;
  return row?.data ?? {};
}

async function writeState(tx: postgres.TransactionSql, state: StoredState): Promise<void> {
  await tx`
    insert into crm_sync_state (name, data, updated_at) values (${STATE_NAME}, ${tx.json(state as never)}, now())
    on conflict (name) do update set data = excluded.data, updated_at = now()
  `;
}

/** The chosen list, the last run and the counts, for Settings. */
export async function readPushStatus(): Promise<PushStatus> {
  const db = crmDb();
  const state = await readState(db);
  const rows = await db<{ state: PushState; n: number }[]>`
    select state, count(*)::int as n from crm_pushed_leads where state <> 'before' group by state`;
  return {
    setting: state.setting ?? null,
    lastRun: state.lastRun ?? null,
    counts: Object.fromEntries(rows.map((r) => [r.state, r.n])),
  };
}

/**
 * Picks the list new CRM leads go to (null = off). Switching on from off marks
 * every lead already in the CRM, and any still waiting, as `before`: they are
 * never sent. Moving to another list changes nothing already sent.
 */
export async function chooseList(list: { id: string; name: string } | null, by: string): Promise<PushStatus> {
  const db = crmDb();
  await db.begin(async (tx) => {
    await tx`set local lock_timeout = '30s'`;
    await tx`select pg_advisory_xact_lock(${LOCK_KEY})`;
    const state = await readState(tx);
    const before = state.setting ?? null;
    if ((before?.listId ?? null) === (list?.id ?? null)) return;
    if (!before && list) {
      await tx`
        insert into crm_pushed_leads (lead_id, state)
        select l.id, 'before' from crm_leads l where l.id not like 'gf-%'
        on conflict (lead_id) do nothing`;
      await tx`update crm_pushed_leads set state = 'before', updated_at = now() where state in ('waiting', 'failed')`;
    }
    const setting: PushSetting | null = list
      ? { listId: list.id, listName: list.name, chosenAt: new Date().toISOString(), chosenBy: by }
      : null;
    await writeState(tx, { ...state, setting });
    console.log("[push-leads] list", before?.listId ?? "off", "→", setting?.listId ?? "off", "by", by);
  });
  return readPushStatus();
}

async function readCandidates(tx: postgres.TransactionSql): Promise<Candidate[]> {
  const rows = await tx<
    {
      lead_id: string;
      lead: Candidate["lead"];
      contacts: Candidate["contacts"];
      from_dialer: boolean;
      state: PushState | null;
      attempts: number | null;
    }[]
  >`
    select l.id as lead_id,
      jsonb_build_object('name', l.data -> 'name', 'dnc', l.data -> 'dnc') as lead,
      coalesce((
        select jsonb_agg(jsonb_build_object('name', c.data -> 'name', 'email', c.data -> 'email', 'phone', c.data -> 'phone') order by c.id)
        from crm_contacts c where c.lead_id = l.id
      ), '[]'::jsonb) as contacts,
      exists (select 1 from crm_dialer_leads d where d.lead_id = l.id) as from_dialer,
      p.state, p.attempts
    from crm_leads l
    left join crm_pushed_leads p on p.lead_id = l.id
    where l.id not like 'gf-%' and (p.lead_id is null or p.state in ('waiting', 'failed'))
    -- New leads first, so leads that wait for a phone can never crowd them out of the limit.
    order by (p.lead_id is null) desc, l.id
    limit ${MAX_CANDIDATES}
  `;
  return rows.map((r) => ({
    leadId: r.lead_id,
    lead: r.lead,
    contacts: r.contacts,
    fromDialer: r.from_dialer,
    row: r.state ? { state: r.state, attempts: r.attempts ?? 0 } : null,
  }));
}

async function record(
  tx: postgres.TransactionSql,
  row: { leadId: string; state: PushState; listId: string; phone10: string; reason: string | null; attempts: number },
): Promise<void> {
  await tx`
    insert into crm_pushed_leads (lead_id, state, list_id, phone10, reason, attempts)
    values (${row.leadId}, ${row.state}, ${row.listId}, ${row.phone10}, ${row.reason}, ${row.attempts})
    on conflict (lead_id) do update set state = excluded.state, list_id = excluded.list_id, phone10 = excluded.phone10,
      reason = excluded.reason, attempts = excluded.attempts, updated_at = now()
  `;
}

/** Shows what a run would send right now, without sending or saving anything. */
export async function dryRunPush(): Promise<PushDryRun> {
  const db = crmDb();
  return db.begin(async (tx) => {
    const state = await readState(tx);
    const listId = state.setting?.listId ?? null;
    const plan = planPush(await readCandidates(tx));
    return {
      on: Boolean(listId),
      listId,
      wouldSend: listId ? plan.send.map((s) => ({ leadId: s.leadId, phone10: s.phone10 })) : [],
      wouldWait: plan.wait,
    };
  });
}

export async function runPush(): Promise<PushRunResult> {
  const db = crmDb();
  const at = new Date().toISOString();
  const empty = { sent: 0, onList: 0, held: 0, failed: 0, waiting: 0, left: 0 };
  return db.begin(async (tx) => {
    const [lock] = await tx<{ locked: boolean }[]>`select pg_try_advisory_xact_lock(${LOCK_KEY}) as locked`;
    if (!lock?.locked || !dialerSendsOn()) return { at, ran: false, on: false, listId: null, ...empty };

    const state = await readState(tx);
    const listId = state.setting?.listId ?? null;
    if (!listId) {
      const result: PushRunResult = { at, ran: true, on: false, listId: null, ...empty };
      await writeState(tx, { ...state, lastRun: result });
      return result;
    }

    const plan = planPush(await readCandidates(tx));
    const result: PushRunResult = { at, ran: true, on: true, listId, ...empty, waiting: plan.wait.length };

    if (plan.wait.length) {
      await tx`
        insert into crm_pushed_leads (lead_id, state, reason)
        select x.lead_id, 'waiting', x.reason from jsonb_to_recordset(${tx.json(plan.wait.map((w) => ({ lead_id: w.leadId, reason: w.reason })) as never)}::jsonb)
          as x(lead_id text, reason text)
        on conflict (lead_id) do update set state = 'waiting', reason = excluded.reason, updated_at = now()
        where crm_pushed_leads.state in ('waiting', 'failed')
          and (crm_pushed_leads.state, crm_pushed_leads.reason) is distinct from ('waiting', excluded.reason)
      `;
    }

    const started = Date.now();
    for (const [i, item] of plan.send.entries()) {
      if (i >= MAX_SENDS_PER_RUN || Date.now() - started > SEND_BUDGET_MS) {
        result.left = plan.send.length - i;
        break;
      }
      try {
        const answer = await gofunnelTool("add_leads", { listId, people: [item.person] });
        const outcome = readAddAnswer(answer);
        await record(tx, { leadId: item.leadId, state: outcome.state, listId, phone10: item.phone10, reason: outcome.reason, attempts: item.attempts });
        if (outcome.state === "sent") result.sent++;
        else if (outcome.state === "on_list") result.onList++;
        else result.held++;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const next = afterFailure(item.attempts);
        await record(tx, { leadId: item.leadId, state: next.state, listId, phone10: item.phone10, reason: message.slice(0, 500), attempts: next.attempts });
        result.failed++;
        result.error = message;
        // A refusal about this one person: carry on with the rest. Anything else (the list is gone, the
        // dialer is down or busy) would fail the same way for everyone: stop until the next run.
        const personal = err instanceof HttpError && err.status === 409 && /people\[/.test(message);
        if (!personal) {
          result.left = plan.send.length - i - 1;
          break;
        }
      }
    }

    await writeState(tx, { ...state, lastRun: result });
    return result;
  });
}

/**
 * What an admin sees of the list engine (plan §5.6, §4.5): GET /api/engine/status and the go-live dry-run report
 * (GET /api/engine/bootstrap). Read only, except `markEveryLead`, which only marks leads for the next ticks.
 */

import { crmDb } from "./crmDb.js";
import { dialerSendsOn } from "./dialerSends.js";
import { engineMode } from "./engineRunPlan.js";
import { env } from "./http.js";

/**
 * Every lead, marked to be evaluated by the next ticks (300 a minute). Each lead's first evaluation reads it from
 * its history (§4.5). The marks sort LAST (marked_at = infinity), so a real change or new arrival (marked now by
 * the capture triggers, which keep the earliest mark) never waits behind the go-live backlog.
 */
export async function markEveryLead(): Promise<{ marked: number; leads: number }> {
  const db = crmDb();
  const marked = await db`
    insert into crm_engine_dirty (lead_id, marked_at) select id, 'infinity'::timestamptz from crm_leads
    on conflict (lead_id) do nothing returning lead_id`;
  const [{ n }] = (await db`select count(*)::int as n from crm_leads`) as unknown as [{ n: number }];
  return { marked: marked.length, leads: n };
}

/** Where a lead came from, by its id: `close` (`close-…`, the Close sync/import), `dialer` (`gf-…`, the dialer's lead sync and webhooks), else `crm` (made in the CRM). */
export function leadSource(leadId: string): "close" | "dialer" | "crm" {
  return leadId.startsWith("close-") ? "close" : leadId.startsWith("gf-") ? "dialer" : "crm";
}

/** `{ close: { leads, lists: { urgent: n, … } }, dialer: …, crm: … }` from evaluated leads and current members. */
export function leadSourceSplit(leads: readonly { lead_id: string }[], members: readonly { lead_id: string; list_id: string }[]) {
  const out: Record<string, { leads: number; lists: Record<string, number> }> = {};
  for (const l of leads) (out[leadSource(l.lead_id)] ??= { leads: 0, lists: {} }).leads++;
  for (const m of members) {
    const s = (out[leadSource(m.lead_id)] ??= { leads: 0, lists: {} });
    s.lists[m.list_id] = (s.lists[m.list_id] ?? 0) + 1;
  }
  return out;
}

/** Members now on each list, by what the dialer said, with the reasons people are held back. */
async function membersByList() {
  const db = crmDb();
  const rows = await db<{ list_id: string; name: string; sync_enabled: boolean; dialer_status: string | null; dialer_reason: string | null; n: number }[]>`
    select l.list_id, l.name, l.sync_enabled, m.dialer_status, m.dialer_reason, count(m.id)::int as n
    from crm_engine_lists l left join crm_engine_members m on m.list_id = l.list_id and m.exited_at is null
    group by l.list_id, l.name, l.sync_enabled, l.sort, m.dialer_status, m.dialer_reason
    order by l.sort`;
  const lists = new Map<string, { listId: string; name: string; syncEnabled: boolean; members: number; byStatus: Record<string, number>; heldReasons: Record<string, number> }>();
  for (const r of rows) {
    const l = lists.get(r.list_id) ?? { listId: r.list_id, name: r.name, syncEnabled: r.sync_enabled, members: 0, byStatus: {}, heldReasons: {} };
    lists.set(r.list_id, l);
    if (!r.n) continue;
    l.members += r.n;
    const status = r.dialer_status ?? "not_sent";
    l.byStatus[status] = (l.byStatus[status] ?? 0) + r.n;
    if (r.dialer_status === "not_in_dialer") l.heldReasons[r.dialer_reason ?? "unknown"] = (l.heldReasons[r.dialer_reason ?? "unknown"] ?? 0) + r.n;
  }
  return [...lists.values()];
}

/** The go-live dry run (§4.5 step 2): how many leads the engine has looked at, and who is on which list. */
export async function bootstrapReport() {
  const db = crmDb();
  const [counts] = await db<{ leads: number; evaluated: number; waiting: number; due: number }[]>`
    select (select count(*)::int from crm_leads) as leads,
      (select count(*)::int from crm_engine_leads where evaluated_at is not null) as evaluated,
      (select count(*)::int from crm_engine_dirty) as waiting,
      (select count(*)::int from crm_engine_leads where next_due_at <= now()) as due`;
  const paths = await db<{ path: string | null; n: number }[]>`
    select path, count(*)::int as n from crm_engine_leads where evaluated_at is not null group by path order by n desc`;
  // Split by where the lead came from (its id): bulk-imported dialer leads (gf-…) carry a recent createdAt, so a
  // crowd of them on Urgent / Speed To Lead shows up here before go-live.
  const evaluatedLeads = await db<{ lead_id: string }[]>`select lead_id from crm_engine_leads where evaluated_at is not null`;
  const activeMembers = await db<{ lead_id: string; list_id: string }[]>`select lead_id, list_id from crm_engine_members where exited_at is null`;
  const phones = await db<{ phone_state: string | null; n: number }[]>`
    select phone_state, count(*)::int as n from crm_engine_leads where evaluated_at is not null group by phone_state order by n desc`;
  return {
    mode: engineMode(process.env.CRM_ENGINE),
    leads: counts!.leads,
    evaluated: counts!.evaluated,
    waitingToBeEvaluated: counts!.waiting,
    due: counts!.due,
    paths: Object.fromEntries(paths.map((p) => [p.path ?? "none", p.n])),
    phones: Object.fromEntries(phones.map((p) => [p.phone_state ?? "unknown", p.n])),
    lists: await membersByList(),
    byLeadSource: leadSourceSplit(evaluatedLeads, activeMembers),
  };
}

/** GET /api/engine/status (§5.6). */
export async function engineStatus() {
  const db = crmDb();
  const outbox = await db<{ op: string; state: string; n: number; oldest: string | null }[]>`
    select op, state, count(*)::int as n, min(created_at)::text as oldest from crm_engine_outbox
    where state in ('pending', 'sending', 'failed') group by op, state order by op, state`;
  const [lastError] = await db<{ id: number; op: string; state: string; last_error: string; at: string }[]>`
    select id::int as id, op, state, last_error, updated_at::text as at from crm_engine_outbox
    where last_error is not null and state <> 'cancelled' order by updated_at desc limit 1`;
  // Urgent speed so far: from joining Urgent to the dialer confirming the add.
  const [speed] = await db<{ n: number; p50: number | null; p95: number | null }[]>`
    select count(*)::int as n,
      percentile_cont(0.5) within group (order by s) as p50,
      percentile_cont(0.95) within group (order by s) as p95
    from (
      select extract(epoch from (o.updated_at - m.entered_at)) as s
      from crm_engine_members m join crm_engine_outbox o on o.member_id = m.id and o.op = 'add' and o.state = 'done'
      where m.list_id = 'urgent' and m.entered_at > now() - interval '7 days'
    ) x`;
  // From the Close event to the first call, for Urgent members that have both (the §5.6 trigger: median over 60 s).
  const [firstCall] = await db<{ n: number; p50: number | null; p95: number | null }[]>`
    select count(*)::int as n,
      percentile_cont(0.5) within group (order by s) as p50,
      percentile_cont(0.95) within group (order by s) as p95
    from (
      select extract(epoch from (first_call_at - arrival_event_at)) as s from crm_engine_members
      where list_id = 'urgent' and entered_at > now() - interval '7 days' and arrival_event_at is not null and first_call_at is not null
    ) x`;
  const lists = await db<{ list_id: string; gf_campaign_id: string | null; gf_list_id: string | null; sync_enabled: boolean; dialed: boolean }[]>`
    select list_id, gf_campaign_id, gf_list_id, sync_enabled, dialed from crm_engine_lists order by sort`;
  const state = await db<{ name: string; data: unknown; updated_at: string }[]>`
    select name, data, updated_at::text as updated_at from crm_sync_state where name in ('engine-tick', 'engine-writes')`;
  const tick = state.find((s) => s.name === "engine-tick")?.data as { lastRun?: unknown; busyUntil?: string } | undefined;
  return {
    mode: engineMode(process.env.CRM_ENGINE),
    dialerSendsOn: dialerSendsOn(),
    engineKeySet: !!env("GOFUNNEL_ENGINE_API_KEY"),
    lastTick: tick?.lastRun ?? null,
    writeCounter: state.find((s) => s.name === "engine-writes")?.data ?? null,
    urgentSeconds: { count: speed!.n, p50: speed!.p50, p95: speed!.p95 },
    closeEventToFirstCallSeconds: { count: firstCall!.n, p50: firstCall!.p50, p95: firstCall!.p95 },
    outbox: outbox.map((o) => ({ op: o.op, state: o.state, count: o.n, oldest: o.oldest })),
    lastError: lastError ?? null,
    lists: (await membersByList()).map((m) => ({ ...m, ...lists.find((l) => l.list_id === m.listId) })),
  };
}

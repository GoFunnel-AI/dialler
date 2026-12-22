/**
 * Smart lists that feed the auto-dialer. An admin sends a CRM smart list to a
 * dialer campaign ("Send to dialer"); the CRM makes a dialer list for it on
 * that campaign and keeps the two the same: leads that join the smart list are
 * added, leads that leave it (booked, Do Not Call, too old, …) are taken off.
 * The rules are in ./listSyncPlan.ts, the tables in
 * supabase/migrations/20261222210000_crm_list_links.sql.
 *
 * It never switches a campaign on: a dialer admin does that in the dialer.
 * Runs every five minutes (api/push/lists-sync.ts), and once straight away
 * when a list is sent or taken off. Nothing is read or sent when no list is
 * linked, when CRM_DIALER_SENDS is off, or when no CRM record changed since
 * the last complete run (then at most every 30 minutes, because some smart
 * lists go by age).
 */

import type postgres from "postgres";
import { DIALER_VIEWS, type DialerListLink, type DialerListPreview, type DialerListsAnswer } from "../src/lib/dialerViews.js";
import { crmDb } from "./crmDb.js";
import { dialerSendsOn } from "./dialerSends.js";
import { gofunnelRest, gofunnelTool } from "./gofunnel.js";
import { HttpError } from "./http.js";
import { diffMembers, heldBack, wantedFor, type MemberRow, type SyncRecords } from "./listSyncPlan.js";

const STATE_NAME = "list-sync";
/** The lock only this lane takes. */
const LOCK_KEY = 7_160_421_005;
/** People per request (the dialer's limits: 1,000 to add, 500 to remove). */
const ADD_BATCH = 500;
const REMOVE_BATCH = 500;
/** Start no new request after this long (the functions may run 120 s). */
const BUDGET_MS = 55_000;
const QUIET_RERUN_MS = 30 * 60_000;

type Tx = postgres.TransactionSql;
type Body = { error?: { code?: string; message?: string } };

interface LinkRow {
  view_id: string;
  list_id: string;
  campaign_id: string;
  campaign_name: string;
  active: boolean;
  created_by: string;
  last_run: DialerListLink["lastRun"];
}

export interface ListSyncResult {
  at: string;
  /** False: another run held the lock, sends are off, or there was nothing to look at. */
  ran: boolean;
  lists: { viewId: string; added: number; held: number; removed: number; left: number; error: string | null }[];
}

/** Only the fields the smart lists and the rules read: the whole tables are 10x this. */
async function readRecords(db: postgres.Sql | Tx): Promise<SyncRecords> {
  const pick = (rows: { data: unknown }[]) => rows.map((r) => r.data);
  const leads = await db<{ data: unknown }[]>`
    select jsonb_strip_nulls(jsonb_build_object('id', id, 'name', data -> 'name', 'status', data -> 'status', 'dnc', data -> 'dnc',
      'source', data -> 'source', 'sourceDetail', data -> 'sourceDetail', 'channel', data -> 'channel', 'createdAt', data -> 'createdAt',
      'leadMagnet', data -> 'leadMagnet', 'isWebinar', data -> 'isWebinar', 'program', data -> 'program',
      'nurtureTaggedAt', data -> 'nurtureTaggedAt', 'nurtureClaimedBy', data -> 'nurtureClaimedBy',
      'nurtureClaimedUntil', data -> 'nurtureClaimedUntil')) as data
    from crm_leads order by id`;
  const contacts = await db<{ data: unknown }[]>`
    select jsonb_build_object('id', id, 'leadId', lead_id, 'name', data -> 'name', 'email', data -> 'email', 'phone', data -> 'phone') as data
    from crm_contacts where lead_id is not null order by id`;
  const opportunities = await db<{ data: unknown }[]>`
    select jsonb_build_object('id', id, 'leadId', lead_id, 'status', data -> 'status', 'demoAt', data -> 'demoAt',
      'setAt', data -> 'setAt', 'bookedVia', data -> 'bookedVia') as data
    from crm_opportunities where lead_id is not null`;
  // The only activity a list here goes by: replies by text or email, and opened emails (Positive EM/TXT).
  const activities = await db<{ data: unknown }[]>`
    select jsonb_build_object('id', id, 'leadId', lead_id, 'kind', data -> 'kind', 'direction', data -> 'direction',
      'signal', data -> 'signal', 'at', data -> 'at') as data
    from crm_activities
    where lead_id is not null
      and ((data ->> 'direction' = 'inbound' and data ->> 'kind' in ('sms', 'email')) or data ->> 'signal' = 'email-open')`;
  return {
    leads: pick(leads),
    contacts: pick(contacts),
    opportunities: pick(opportunities),
    activities: pick(activities),
  } as unknown as SyncRecords;
}

async function phonesOnOtherLists(db: postgres.Sql | Tx, viewId: string): Promise<Set<string>> {
  const rows = await db<{ phone10: string }[]>`
    select distinct m.phone10 from crm_list_members m join crm_list_links l using (view_id)
    where m.view_id <> ${viewId} and m.state = 'sent' and l.active`;
  return new Set(rows.map((r) => r.phone10));
}

/** One dialer request; a refusal or a failure comes back as words, never thrown. */
async function send(path: string, body: unknown): Promise<{ body: unknown; error: string | null }> {
  try {
    const res = await gofunnelRest<Body>("POST", path, body);
    const error = res.body.error ? (res.body.error.message ?? res.body.error.code ?? `The dialer answered ${res.status}.`) : null;
    return { body: res.body, error };
  } catch (err) {
    return { body: null, error: err instanceof Error ? err.message : String(err) };
  }
}

async function syncOne(tx: Tx, link: LinkRow, records: SyncRecords, deadline: number): Promise<ListSyncResult["lists"][number]> {
  const viewId = link.view_id;
  const members = await tx<MemberRow[]>`select phone10, state from crm_list_members where view_id = ${viewId}`;
  const { wanted } = link.active
    ? wantedFor(viewId, records, await phonesOnOtherLists(tx, viewId), new Date())
    : { wanted: new Map() };
  const { add, remove, forget } = diffMembers(wanted, members);
  const out = { viewId, added: 0, held: 0, removed: 0, left: 0, error: null as string | null };
  const list = `/lists/${encodeURIComponent(link.list_id)}/contacts`;

  if (forget.length) await tx`delete from crm_list_members where view_id = ${viewId} and phone10 = any(${forget}::text[])`;

  // People who must come off go first.
  for (let i = 0; i < remove.length && !out.error && Date.now() < deadline; i += REMOVE_BATCH) {
    const batch = remove.slice(i, i + REMOVE_BATCH);
    const res = await send(`${list}/remove`, { phones: batch.map((p) => `+1${p}`) });
    out.error = res.error;
    if (res.error) break;
    await tx`delete from crm_list_members where view_id = ${viewId} and phone10 = any(${batch}::text[])`;
    out.removed += batch.length;
  }
  for (let i = 0; i < add.length && !out.error && Date.now() < deadline; i += ADD_BATCH) {
    const batch = add.slice(i, i + ADD_BATCH);
    const res = await send(list, { contacts: batch.map((w) => w.contact) });
    out.error = res.error;
    if (res.error) break;
    const held = heldBack(res.body, batch.length);
    const rows = batch.map((w, n) => ({
      phone10: w.phone10,
      lead_id: w.leadId,
      state: held.has(n) ? "held" : "sent",
      reason: held.get(n) ?? null,
    }));
    await tx`
      insert into crm_list_members (view_id, phone10, lead_id, state, reason)
      select ${viewId}, x.phone10, x.lead_id, x.state, x.reason
      from jsonb_to_recordset(${tx.json(rows as never)}::jsonb) as x(phone10 text, lead_id text, state text, reason text)
      on conflict (view_id, phone10) do update set lead_id = excluded.lead_id, state = excluded.state, reason = excluded.reason`;
    out.held += held.size;
    out.added += batch.length - held.size;
  }
  out.left = remove.length - out.removed + (add.length - out.added - out.held);

  const lastRun = { at: new Date().toISOString(), left: out.left, error: out.error };
  await tx`update crm_list_links set last_run = ${tx.json(lastRun)} where view_id = ${viewId}`;
  return out;
}

/** Brings every linked dialer list in line with its smart list. `force` skips the "nothing changed" check. */
export async function runListSync(options: { force?: boolean } = {}): Promise<ListSyncResult> {
  const at = new Date().toISOString();
  if (!dialerSendsOn()) return { at, ran: false, lists: [] };
  return crmDb().begin(async (tx) => {
    const [lock] = await tx<{ locked: boolean }[]>`select pg_try_advisory_xact_lock(${LOCK_KEY}) as locked`;
    if (!lock?.locked) return { at, ran: false, lists: [] };
    const links = await tx<LinkRow[]>`
      select view_id, list_id, campaign_id, campaign_name, active, created_by, last_run from crm_list_links l
      where active or exists (select 1 from crm_list_members m where m.view_id = l.view_id)
      order by active, created_at`;
    if (!links.length) return { at, ran: false, lists: [] };

    const [mark] = await tx<{ mark: string }[]>`
      select concat_ws('|',
        (select max(updated_at) || '/' || count(*) from crm_leads), (select max(updated_at) || '/' || count(*) from crm_contacts),
        (select max(updated_at) || '/' || count(*) from crm_opportunities), (select max(updated_at) || '/' || count(*) from crm_activities)) as mark`;
    const [saved] = await tx<{ data: { mark?: string; at?: string } }[]>`select data from crm_sync_state where name = ${STATE_NAME}`;
    // A list sent or taken off counts as a change too.
    const seen = `${mark.mark}|${links.map((l) => `${l.view_id}:${l.active}`).join(",")}`;
    const same = saved?.data.mark === seen && Date.now() - Date.parse(saved.data.at ?? "") < QUIET_RERUN_MS;
    if (same && !options.force) return { at, ran: false, lists: [] };

    const records = await readRecords(tx);
    const deadline = Date.now() + BUDGET_MS;
    const lists: ListSyncResult["lists"] = [];
    for (const link of links) lists.push(await syncOne(tx, link, records, deadline));

    // Remembered only when everything went: otherwise the next run looks again.
    const done = lists.every((l) => !l.error && l.left === 0);
    await tx`
      insert into crm_sync_state (name, data, updated_at)
      values (${STATE_NAME}, ${tx.json({ ...(done ? { mark: seen } : {}), at, lists } as never)}, now())
      on conflict (name) do update set data = excluded.data, updated_at = now()`;
    return { at, ran: true, lists };
  });
}

export async function readLinks(): Promise<DialerListLink[]> {
  const rows = await crmDb()<(LinkRow & { sent: number; held: number })[]>`
    select l.view_id, l.list_id, l.campaign_id, l.campaign_name, l.active, l.created_by, l.last_run,
      count(m.phone10) filter (where m.state = 'sent')::int as sent, count(m.phone10) filter (where m.state = 'held')::int as held
    from crm_list_links l left join crm_list_members m using (view_id)
    group by l.view_id order by l.created_at`;
  return rows.map((r) => ({
    viewId: r.view_id,
    name: DIALER_VIEWS[r.view_id] ?? r.view_id,
    campaignId: r.campaign_id,
    campaignName: r.campaign_name,
    active: r.active,
    createdBy: r.created_by,
    sent: r.sent,
    held: r.held,
    lastRun: r.last_run,
  }));
}

/** How many people of this smart list the dialer would get, and how many stay off. Sends nothing. */
export async function previewList(viewId: string): Promise<DialerListPreview> {
  const db = crmDb();
  const { wanted, kept } = wantedFor(viewId, await readRecords(db), await phonesOnOtherLists(db, viewId), new Date());
  return { callable: wanted.size, kept };
}

export async function listsAnswer(canChange: boolean, viewId?: string): Promise<DialerListsAnswer> {
  const [links, preview, onCampaign] = await Promise.all([
    readLinks(),
    viewId ? previewList(viewId) : undefined,
    viewId ? isOnCampaign(viewId) : undefined,
  ]);
  return { canChange, sendsOn: dialerSendsOn(), links, ...(preview ? { preview, onCampaign } : {}) };
}

interface CampaignAnswer extends Body {
  name?: string;
  status?: string;
  lists?: { list_id: string }[];
}

/** Whether the dialer has this smart list's dialer list on its campaign; null when it isn't linked or can't be read. */
async function isOnCampaign(viewId: string): Promise<boolean | null> {
  const [link] = await crmDb()<LinkRow[]>`select * from crm_list_links where view_id = ${viewId} and active`;
  if (!link) return null;
  try {
    const { body } = await gofunnelRest<CampaignAnswer>("GET", `/campaigns/${encodeURIComponent(link.campaign_id)}`);
    return Array.isArray(body.lists) ? body.lists.some((l) => l.list_id === link.list_id) : null;
  } catch {
    return null;
  }
}

/** The dialer list id in `create_list`'s answer. */
function newListId(answer: unknown): string | null {
  const a = (answer ?? {}) as { dialListId?: unknown; listId?: unknown; id?: unknown };
  const id = a.dialListId ?? a.listId ?? a.id;
  return typeof id === "string" && id ? id : null;
}

/** Sends a smart list to a campaign: makes its dialer list (once) and links it. The people go with the next run. */
export async function linkList(viewId: string, campaignId: string, by: string): Promise<void> {
  if (!dialerSendsOn()) throw new HttpError(409, "sends_off", "Sending to the dialer is switched off on the server.");
  await crmDb().begin(async (tx) => {
    // Two clicks at once must not make two dialer lists.
    await tx`set local lock_timeout = '20s'`;
    await tx`lock table crm_list_links in share row exclusive mode`;
    const [had] = await tx<LinkRow[]>`select * from crm_list_links where view_id = ${viewId}`;
    if (had && had.campaign_id !== campaignId) {
      throw new HttpError(409, "other_campaign", `This list already belongs to the campaign ${had.campaign_name}. Pick that one.`);
    }
    if (had) {
      await tx`update crm_list_links set active = true where view_id = ${viewId}`;
      return;
    }
    const { status, body } = await gofunnelRest<CampaignAnswer>("GET", `/campaigns/${encodeURIComponent(campaignId)}`);
    if (status !== 200 || !body.name) throw new HttpError(409, "unknown_campaign", "That campaign isn't in the dialer anymore. Reload and pick again.");
    // The dialer won't make a list straight on a paused campaign, but lets a
    // person add a finished one there: the pop-up says so (`isOnCampaign`).
    const listId = newListId(
      await gofunnelTool("create_list", {
        name: `CRM · ${DIALER_VIEWS[viewId]}`,
        kind: "empty",
        ...(body.status === "active" ? { campaignId } : {}),
      }),
    );
    if (!listId) throw new HttpError(502, "dialer_error", "The dialer made the list but didn't say which one it is. Ask an admin before trying again.");
    await tx`
      insert into crm_list_links (view_id, list_id, campaign_id, campaign_name, created_by)
      values (${viewId}, ${listId}, ${campaignId}, ${body.name.slice(0, 200)}, ${by.slice(0, 200)})`;
  });
}

/** Takes a smart list off the dialer: the next run removes its people from the dialer list. */
export async function unlinkList(viewId: string): Promise<void> {
  await crmDb()`update crm_list_links set active = false where view_id = ${viewId}`;
}

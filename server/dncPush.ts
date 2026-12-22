/**
 * The DNC push: "Do Not Call" in the CRM (`lead.dnc`) reaches the dialer's Do
 * Not Call list, and comes off again if the CRM clears it. Run every minute by
 * the schedule (api/push/dnc.ts); the rules are in ./dncPushPlan.ts.
 *
 * What it remembers: the server-only table crm_dialer_dnc
 * (supabase/migrations/20261222151000_crm_dialer_dnc.sql), one row per number
 * sent, and whether the CRM put it there. `crm_sync_state` row "push-dnc" holds
 * the last run's counts.
 *
 * One run, in one database transaction with a lock, so two runs (the schedule
 * and an admin) never overlap; a second one answers "busy" and does nothing.
 * A minute with nothing new sends the dialer nothing.
 */

import type postgres from "postgres";
import { crmDb } from "./crmDb.js";
import { dialerSendsOn } from "./dialerSends.js";
import { gofunnelRest } from "./gofunnel.js";
import { runDncPush, type DncPushCounts, type DncRow, type DncStore } from "./dncPushPlan.js";

const STATE_NAME = "push-dnc";
/** Any fixed number: the lock only this push takes. */
const LOCK_KEY = 7_160_421_003;

export interface DncPushResult extends DncPushCounts {
  at: string;
  /** False when another run held the lock, or sends are off (dialerSends.ts): nothing was done. */
  ran: boolean;
}

/** The crm_dialer_dnc table, read and written inside the run's transaction. */
export function tableStore(tx: postgres.TransactionSql): DncStore {
  return {
    async wantedPhones() {
      const rows = await tx<{ phone: string | null }[]>`
        select c.data ->> 'phone' as phone
        from crm_leads l join crm_contacts c on c.lead_id = l.id
        where l.data -> 'dnc' = 'true'::jsonb`;
      return rows.map((r) => r.phone);
    },
    async rows() {
      const rows = await tx<{ phone10: string; ours: boolean; dialer_source: string | null }[]>`
        select phone10, ours, dialer_source from crm_dialer_dnc`;
      return rows.map((r) => ({ phone10: r.phone10, ours: r.ours, source: r.dialer_source }));
    },
    async save(rows: DncRow[]) {
      if (!rows.length) return;
      const data = rows.map((r) => ({ phone10: r.phone10, ours: r.ours, dialer_source: r.source ?? null }));
      await tx`
        insert into crm_dialer_dnc (phone10, ours, dialer_source)
        select x.phone10, x.ours, x.dialer_source
        from jsonb_to_recordset(${tx.json(data as never)}::jsonb) as x(phone10 text, ours boolean, dialer_source text)
        on conflict (phone10) do update set ours = excluded.ours, dialer_source = excluded.dialer_source, sent_at = now()`;
    },
    async drop(phone10s: string[]) {
      if (!phone10s.length) return;
      await tx`delete from crm_dialer_dnc where phone10 = any(${phone10s}::text[])`;
    },
  };
}

export async function pushDnc(): Promise<DncPushResult> {
  if (!dialerSendsOn()) {
    return { at: new Date().toISOString(), ran: false, wanted: 0, checked: 0, alreadyOn: 0, added: 0, removed: 0, notRemoved: 0, forgotten: 0, waiting: 0, error: null };
  }
  const db = crmDb();
  const at = new Date().toISOString();
  return db.begin(async (tx) => {
    const [lock] = await tx<{ locked: boolean }[]>`select pg_try_advisory_xact_lock(${LOCK_KEY}) as locked`;
    if (!lock?.locked) {
      return { at, ran: false, wanted: 0, checked: 0, alreadyOn: 0, added: 0, removed: 0, notRemoved: 0, forgotten: 0, waiting: 0, error: null };
    }
    const counts = await runDncPush(tableStore(tx), (method, path, body) => gofunnelRest(method, path, body));
    const result: DncPushResult = { at, ran: true, ...counts };
    // Its own row only: shows when it last ran and what it did.
    await tx`
      insert into crm_sync_state (name, data, updated_at) values (${STATE_NAME}, ${tx.json({ lastRun: result } as never)}, now())
      on conflict (name) do update set data = excluded.data, updated_at = now()`;
    return result;
  });
}

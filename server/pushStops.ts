/**
 * push-stops: a lead the CRM says shouldn't be auto-dialed (booked, won, a
 * bad fit) comes off the dialer's lists. Run every minute by the schedule
 * (api/push/stops.ts); the rule and the diff are in ./pushStopsPlan.ts.
 *
 * Dialer side (guide: "Stops"): POST /stops takes people off the lists in its
 * `scope` (none: every list) and out of the dialing queue. While no engine list
 * has a GoFunnel list (crm_engine_lists.gf_list_id all null), the CRM sends it
 * unscoped, as it always has. Once one does, the scope is every list in the
 * workspace (GET /lists) except the engine's own, so the engine's lists keep
 * the people it put there (plan §6, Phase 1 PR 6); hand-dial and inbound lists,
 * which GET /lists doesn't return, then get no stops. No list left: no stop is
 * sent, never an unscoped one. It is not Do Not
 * Call: a later list, trigger or hand-pick can add them back, and a rep can
 * still dial them by hand. POST /stops/release only clears the stop record:
 * nobody is put back on a list.
 *
 * Where it keeps its place: `crm_dialer_stops` (server only,
 * supabase/migrations/20261222152000_crm_dialer_stops.sql), one row per phone
 * the CRM stopped, with why; `released_at` once the CRM released it. Its
 * `crm_sync_state` row "push-stops" holds the last run's result.
 *
 * One run, in one database transaction:
 * 1. Takes the lane's lock; a second run at the same moment answers "busy".
 * 2. Reads every lead's status and Do Not Call flag, every set's status,
 *    every contact's phone, and the stops it already sent.
 * 3. Sends only the difference: new stops in one request per 100 lists of
 *    scope (normally one), releases in another (at most MAX_PER_RUN each; the
 *    rest go next minute). A stop counts only once every request for it was
 *    accepted. A request
 *    the dialer doesn't accept, or that gets no answer, is logged and retried
 *    next run; nothing is recorded for it, and what the other request
 *    confirmed still commits. Re-running changes nothing.
 */

import { crmDb } from "./crmDb.js";
import { dialerSendsOn } from "./dialerSends.js";
import { gofunnelRest } from "./gofunnel.js";
import {
  planStops,
  readDialerListIds,
  STOP_LEAD_STATUSES,
  STOP_SET_STATUSES,
  engineListsLive,
  stopBodies,
  stopScopes,
  type CrmContactRow,
  type CrmLeadRow,
  type CrmSetRow,
  type SentStop,
  type StopScopes,
} from "./pushStopsPlan.js";

const STATE_NAME = "push-stops";
/** The lock only this lane takes. */
const LOCK_KEY = 7_160_421_004;
/** The dialer takes 5,000 a request; a run sends at most one stop and one release request. */
const MAX_PER_RUN = 1000;

export interface PushStopsResult {
  at: string;
  /** False when another run held the lock, or sends are off (dialerSends.ts): nothing was done. */
  ran: boolean;
  dryRun: boolean;
  /** Phones the CRM wants off the dialer's lists right now. */
  wanted: number;
  /** Phones stopped by this run (accepted by the dialer). */
  stopped: number;
  /** Lists this run's stops were scoped to (every dialer list except the engine's); null: unscoped (every list). */
  scopeLists: number | null;
  /** Phones whose CRM stop this run released. */
  released: number;
  /** Stops and releases left for the next run. */
  waiting: number;
  /** Requests the dialer didn't accept this run (retried next run). */
  errors: string[];
  /** Dry run only: what a real run would send. */
  plan?: { stop: { phone: string; reason: string }[]; release: string[]; scope: string[] | "unscoped" };
}

type DialerError = { error?: { code?: string; message?: string } };

const e164 = (phone10: string) => `+1${phone10}`;
/** What the dialer's Stopped people list shows as the reason. */
const dialerReason = (reason: string) => `CRM: ${reason}`.slice(0, 120);

function refusal(what: string, status: number, body: DialerError): string {
  return `${what}: ${status} ${body.error?.code ?? ""} ${body.error?.message ?? ""}`.trim();
}

/**
 * One dialer request that never throws: a network error, timeout or 5xx comes back as
 * null and goes in `errors`, so what earlier requests in this run confirmed still commits.
 */
async function ask<T>(what: string, path: string, body: unknown, errors: string[]): Promise<{ status: number; body: T } | null> {
  try {
    return await gofunnelRest<T>("POST", path, body);
  } catch (err) {
    errors.push(`${what}: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  }
}

export async function pushStops(options: { dryRun?: boolean } = {}): Promise<PushStopsResult> {
  const dryRun = options.dryRun === true;
  if (!dryRun && !dialerSendsOn()) {
    return { at: new Date().toISOString(), ran: false, dryRun, wanted: 0, stopped: 0, scopeLists: 0, released: 0, waiting: 0, errors: [] };
  }
  const db = crmDb();
  const at = new Date().toISOString();
  return db.begin(async (tx) => {
    const result: PushStopsResult = { at, ran: false, dryRun, wanted: 0, stopped: 0, scopeLists: 0, released: 0, waiting: 0, errors: [] };
    const [lock] = await tx<{ locked: boolean }[]>`select pg_try_advisory_xact_lock(${LOCK_KEY}) as locked`;
    if (!lock?.locked) return result;
    result.ran = true;

    const leads = await tx<CrmLeadRow[]>`
      select id, coalesce(data ->> 'status', '') as status, coalesce(data -> 'dnc' = 'true'::jsonb, false) as dnc
      from crm_leads l where data -> 'dnc' = 'true'::jsonb or data ->> 'status' = any(${[...STOP_LEAD_STATUSES]}::text[])
        or exists (select 1 from crm_opportunities o where o.lead_id = l.id and o.data ->> 'status' = any(${[...STOP_SET_STATUSES]}::text[]))`;
    const sets = await tx<CrmSetRow[]>`
      select lead_id as "leadId", coalesce(data ->> 'status', '') as status
      from crm_opportunities where lead_id is not null`;
    const contacts = await tx<CrmContactRow[]>`
      select lead_id as "leadId", coalesce(data ->> 'phone', '') as phone
      from crm_contacts where lead_id = any(${leads.map((l) => l.id)}::text[])`;
    const sent = await tx<SentStop[]>`
      select phone10, reason, lead_id as "leadId" from crm_dialer_stops where released_at is null`;

    const plan = planStops({ leads, sets, contacts, sent, max: MAX_PER_RUN });
    result.wanted = plan.wanted;
    result.waiting = plan.waiting;

    // Which lists the stops may reach: only needed when there is something to stop.
    let scopes: StopScopes = [];
    if (plan.stop.length) {
      // The engine's lists. Guarded so the job keeps working on a database where the
      // engine migration (20261224100000_crm_engine.sql) isn't applied yet: no engine lists then.
      const [engineTable] = await tx<{ ready: boolean }[]>`select to_regclass('public.crm_engine_lists') is not null as ready`;
      const engine = engineTable?.ready
        ? await tx<{ id: string }[]>`select gf_list_id as id from crm_engine_lists where gf_list_id is not null`
        : [];
      if (!engineListsLive(engine.map((r) => r.id))) {
        // The engine isn't live: the stop goes out unscoped, exactly as before.
        scopes = "unscoped";
        result.scopeLists = null;
      } else {
        try {
          scopes = stopScopes(await readDialerListIds(gofunnelRest), engine.map((r) => r.id));
        } catch (err) {
          // The dialer's lists couldn't be read: no stop this run (never an unscoped one); retried next run.
          result.errors.push(err instanceof Error ? err.message : String(err));
        }
        result.scopeLists = scopes.reduce((n, s) => n + s.list_ids.length, 0);
      }
    }

    if (dryRun) {
      result.plan = {
        stop: plan.stop.map((s) => ({ phone: e164(s.phone10), reason: s.reason })),
        release: plan.release.map(e164),
        scope: scopes === "unscoped" ? "unscoped" : scopes.flatMap((s) => s.list_ids),
      };
      return result;
    }

    const bodies = stopBodies(
      plan.stop.map((s) => ({ phone: e164(s.phone10), reason: dialerReason(s.reason) })),
      scopes,
    );
    if (bodies.length) {
      // One request (unscoped), or one per scope chunk (normally one). The stops count only when every request was accepted.
      const answers: { accepted?: number; invalid?: string[] }[] = [];
      for (const body of bodies) {
        const res = await ask<{ accepted?: number; invalid?: string[] } & DialerError>("stops", "/stops", body, result.errors);
        if (!res) break; // No answer: nothing recorded, so the next run sends these again (a stop is safe to repeat).
        if (res.status !== 202 && res.status !== 200) {
          result.errors.push(refusal("stops", res.status, res.body));
          break;
        }
        answers.push(res.body);
      }
      if (answers.length === bodies.length) {
        // A number the dialer calls invalid isn't recorded, so it's tried again (dialablePhone rules these out).
        const invalid = new Set(answers.flatMap((a) => a.invalid ?? []).map((raw) => raw.replace(/\D/g, "").slice(-10)));
        if (invalid.size) console.warn("[push-stops] the dialer called numbers invalid:", invalid.size);
        const rows = plan.stop
          .filter((s) => !invalid.has(s.phone10))
          .map((s) => ({ phone10: s.phone10, lead_id: s.leadId, reason: s.reason }));
        if (rows.length) {
          await tx`
            insert into crm_dialer_stops (phone10, lead_id, reason, stopped_at, released_at)
            select x.phone10, x.lead_id, x.reason, now(), null
            from jsonb_to_recordset(${tx.json(rows as never)}::jsonb) as x(phone10 text, lead_id text, reason text)
            on conflict (phone10) do update
              set lead_id = excluded.lead_id, reason = excluded.reason, stopped_at = now(), released_at = null
          `;
        }
        result.stopped = rows.length;
      }
    } else if (plan.stop.length && !result.errors.length) {
      // Engine live and every list is the engine's (or there are none): nothing to scope a stop to, so nothing is sent.
      console.warn("[push-stops] no non-engine dialer list to scope stops to; sent none");
    }

    if (plan.release.length) {
      const res = await ask<{ released?: string[]; not_stopped?: string[] } & DialerError>("release", "/stops/release", {
        phones: plan.release.map(e164),
      }, result.errors);
      if (!res) {
        // No answer: still recorded as in force, so the next run releases it again (safe to repeat).
      } else if (res.status === 200 || res.status === 202) {
        // Released, or already not stopped: either way the CRM's stop is no longer in force.
        await tx`update crm_dialer_stops set released_at = now() where phone10 = any(${plan.release}::text[]) and released_at is null`;
        result.released = plan.release.length;
      } else {
        result.errors.push(refusal("release", res.status, res.body));
      }
    }

    if (result.errors.length) console.error("[push-stops] the dialer didn't accept:", result.errors.join(" | "));
    // Its own row only: when it last ran and what it did.
    await tx`
      insert into crm_sync_state (name, data, updated_at) values (${STATE_NAME}, ${tx.json({ lastRun: result } as never)}, now())
      on conflict (name) do update set data = excluded.data, updated_at = now()
    `;
    return result;
  });
}

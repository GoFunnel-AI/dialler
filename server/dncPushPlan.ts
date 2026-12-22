/**
 * The rules of the DNC push (server/dncPush.ts runs them every minute): which
 * numbers go onto the dialer's Do Not Call list, which come off, and what the
 * dialer's answers mean. No database and no network here, so every rule is
 * unit-tested with a fake store and a fake dialer (dncPushPlan.test.ts).
 *
 * The rules:
 * - Wanted: every usable US phone of every contact of a lead with `dnc: true`.
 * - A wanted number the CRM hasn't handled is first checked with the dialer.
 *   Already on its list: remembered as not the CRM's (`ours: false`), never
 *   taken off. Not there: added (POST /dnc), remembered as the CRM's.
 * - A number the CRM added that no DNC lead has any more (dnc cleared, lead or
 *   contact deleted, phone changed) is taken off (POST /dnc/remove). If another
 *   DNC lead still has the same number, it stays.
 * - A not-the-CRM's number nobody wants any more is only forgotten: nothing is
 *   sent to the dialer.
 * - The first dialer answer that isn't a success stops the run's dialer calls.
 *   What it already did is kept; the rest is tried again next run.
 */

import type { GofunnelAnswer } from "./gofunnel.js";
import { usPhone10 } from "./inputs.js";

/** One number the CRM has sent (or found already on the dialer's list). */
export interface DncRow {
  phone10: string;
  /** True when the CRM put it on the dialer's list, so it may take it off. */
  ours: boolean;
  /** For `ours: false`: how the dialer says it got there (e.g. "api", "dnc_page"), or "invalid". */
  source?: string | null;
}

/** Where the push keeps what it sent: the crm_dialer_dnc table, or a fake in tests. */
export interface DncStore {
  /** The phone fields of every contact of every lead marked Do Not Call. */
  wantedPhones(): Promise<unknown[]>;
  rows(): Promise<DncRow[]>;
  save(rows: DncRow[]): Promise<void>;
  drop(phone10s: string[]): Promise<void>;
}

/** gofunnelRest, or a fake in tests. */
export type DncRest = (method: "GET" | "POST", path: string, body?: unknown) => Promise<GofunnelAnswer<unknown>>;

export interface DncPlan {
  /** Wanted, never handled: ask the dialer, then add the ones it hasn't got. */
  check: string[];
  /** The CRM's own numbers no DNC lead has any more: take them off. */
  remove: string[];
  /** Not the CRM's, no longer wanted: forget the row, tell the dialer nothing. */
  forget: string[];
}

export interface DncPushCounts {
  /** Distinct usable numbers on DNC leads right now. */
  wanted: number;
  /** Numbers checked with the dialer this run. */
  checked: number;
  /** Of those, already on the dialer's list (remembered as not the CRM's). */
  alreadyOn: number;
  /** Put on the dialer's list by this run. */
  added: number;
  /** Taken off the dialer's list by this run. */
  removed: number;
  /** The CRM's numbers the dialer no longer had, or wouldn't take off (forgotten, nothing removed). */
  notRemoved: number;
  /** Not-the-CRM's rows forgotten. */
  forgotten: number;
  /** Wanted numbers left for the next run (time or size budget). */
  waiting: number;
  /** The dialer's answer that stopped this run's dialer calls, if one did. */
  error: string | null;
}

/** Numbers per GET /dnc?phone= (the dialer's limit). */
export const CHECK_BATCH = 100;
/** Numbers per POST /dnc and /dnc/remove (the dialer's limit is 5,000). */
export const SEND_BATCH = 1000;
/** Numbers checked per run at most: 5 GETs, well inside the key's 60 requests a minute. */
export const MAX_CHECK_PER_RUN = 500;
/** What the dialer's Do Not Call page shows as the reason. */
export const DNC_REASON = "Marked Do Not Call in the License & Scale CRM";

export const e164 = (phone10: string) => `+1${phone10}`;

/** The distinct usable 10-digit numbers among contacts' phone fields. */
export function wantedNumbers(phones: unknown[]): Set<string> {
  const wanted = new Set<string>();
  for (const p of phones) {
    const phone10 = usPhone10(p);
    if (phone10) wanted.add(phone10);
  }
  return wanted;
}

export function planDncPush(wanted: Set<string>, rows: DncRow[]): DncPlan {
  const known = new Set(rows.map((r) => r.phone10));
  return {
    check: [...wanted].filter((p) => !known.has(p)).sort(),
    remove: rows.filter((r) => r.ours && !wanted.has(r.phone10)).map((r) => r.phone10).sort(),
    forget: rows.filter((r) => !r.ours && !wanted.has(r.phone10)).map((r) => r.phone10).sort(),
  };
}

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** The E.164 strings in an answer field, as 10-digit numbers. */
function numbers(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((v) => usPhone10(v)).filter((p): p is string => !!p);
}

/** An answer that isn't a plain success, in words for the run's result. */
function refusal(what: string, answer: GofunnelAnswer<unknown>): string | null {
  const error = (answer.body as { error?: { code?: string; message?: string } } | null)?.error;
  if (answer.status >= 200 && answer.status < 300 && !error) return null;
  return `${what}: ${answer.status} ${error?.code ?? "dialer_error"}`;
}

/** GET /dnc?phone= → which of `asked` are on the list (with their source), which aren't, which it calls invalid. */
export function readCheck(body: unknown, asked: string[]) {
  const answer = (body ?? {}) as { data?: unknown; invalid?: unknown };
  const on = new Map<string, string>();
  const off = new Set<string>();
  for (const item of Array.isArray(answer.data) ? answer.data : []) {
    const entry = (item ?? {}) as { phone?: unknown; on_list?: unknown; source?: unknown };
    const phone10 = usPhone10(entry.phone);
    if (!phone10 || !asked.includes(phone10)) continue;
    if (entry.on_list === true) on.set(phone10, typeof entry.source === "string" ? entry.source.slice(0, 60) : "unknown");
    else if (entry.on_list === false) off.add(phone10);
  }
  const invalid = numbers(answer.invalid).filter((p) => asked.includes(p) && !on.has(p) && !off.has(p));
  return { on, off: [...off], invalid };
}

/** POST /dnc → which of `sent` the dialer now has, and which it calls invalid. */
export function readAdd(body: unknown, sent: string[]) {
  const answer = (body ?? {}) as { added?: unknown; invalid?: unknown };
  const added = new Set(numbers(answer.added));
  return {
    added: sent.filter((p) => added.has(p)),
    invalid: numbers(answer.invalid).filter((p) => sent.includes(p) && !added.has(p)),
  };
}

/**
 * POST /dnc/remove → the numbers the dialer has answered for (taken off, not on
 * its list, refused because they were added in the dialer, or invalid). The
 * CRM forgets all of them; only `removed` were actually taken off.
 */
export function readRemove(body: unknown, sent: string[]) {
  const answer = (body ?? {}) as { removed?: unknown; not_on_list?: unknown; refused?: unknown; invalid?: unknown };
  const removed = new Set(numbers(answer.removed));
  const refused = Array.isArray(answer.refused) ? answer.refused.map((r) => (r as { phone?: unknown } | null)?.phone) : [];
  const settled = new Set([...removed, ...numbers(answer.not_on_list), ...numbers(refused), ...numbers(answer.invalid)]);
  return { removed: sent.filter((p) => removed.has(p)), settled: sent.filter((p) => settled.has(p)) };
}

/**
 * One run: reads the store, sends the dialer only the difference, and saves
 * what the dialer confirmed. `budgetMs`: no new dialer request starts after this.
 */
export async function runDncPush(store: DncStore, rest: DncRest, budgetMs = 30_000): Promise<DncPushCounts> {
  const started = Date.now();
  const wanted = wantedNumbers(await store.wantedPhones());
  const plan = planDncPush(wanted, await store.rows());
  const counts: DncPushCounts = {
    wanted: wanted.size,
    checked: 0,
    alreadyOn: 0,
    added: 0,
    removed: 0,
    notRemoved: 0,
    forgotten: plan.forget.length,
    waiting: 0,
    error: null,
  };
  await store.drop(plan.forget);
  const outOfTime = () => Date.now() - started > budgetMs;

  const send = async (): Promise<string | null> => {
    for (const batch of chunks(plan.remove, SEND_BATCH)) {
      if (outOfTime()) return null;
      const answer = await rest("POST", "/dnc/remove", { phones: batch.map(e164) });
      const no = refusal("remove", answer);
      if (no) return no;
      const { removed, settled } = readRemove(answer.body, batch);
      await store.drop(settled);
      counts.removed += removed.length;
      counts.notRemoved += settled.length - removed.length;
    }

    const toCheck = plan.check.slice(0, MAX_CHECK_PER_RUN);
    const toAdd: string[] = [];
    for (const batch of chunks(toCheck, CHECK_BATCH)) {
      if (outOfTime()) break;
      const answer = await rest("GET", `/dnc?phone=${encodeURIComponent(batch.map(e164).join(","))}`);
      const no = refusal("check", answer);
      if (no) return no;
      const { on, off, invalid } = readCheck(answer.body, batch);
      await store.save([
        ...[...on].map(([phone10, source]) => ({ phone10, ours: false, source })),
        ...invalid.map((phone10) => ({ phone10, ours: false, source: "invalid" })),
      ]);
      counts.checked += batch.length;
      counts.alreadyOn += on.size;
      toAdd.push(...off);
    }

    // Checked just now, so a number the dialer already had is never sent as the CRM's.
    for (const batch of chunks(toAdd, SEND_BATCH)) {
      const answer = await rest("POST", "/dnc", { phones: batch.map(e164), reason: DNC_REASON });
      const no = refusal("add", answer);
      if (no) return no;
      const { added, invalid } = readAdd(answer.body, batch);
      await store.save([
        ...added.map((phone10) => ({ phone10, ours: true })),
        ...invalid.map((phone10) => ({ phone10, ours: false, source: "invalid" })),
      ]);
      counts.added += added.length;
    }
    return null;
  };

  try {
    counts.error = await send();
  } catch (err) {
    // A request that never got an answer: nothing is recorded for it, so it is
    // tried again next run (an add the dialer did take is then found already on
    // the list and kept there for good: the safe side).
    counts.error = (err as Error)?.message ?? "dialer request failed";
  }
  const handled = new Set((await store.rows()).map((r) => r.phone10));
  counts.waiting = [...wanted].filter((p) => !handled.has(p)).length;
  return counts;
}

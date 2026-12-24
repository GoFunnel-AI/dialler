/**
 * The rules of the list engine's sender (server/engineSync.ts), plan §5.5: which outbox rows go to the dialer next,
 * in what batches and order, under which Idempotency-Key, and what each answer means. No database and no network,
 * so it is all unit-tested (engineSyncPlan.test.ts).
 *
 * - Removes before adds; then Urgent first, then Webinar Direct, then the rest by list order (§5.1).
 * - An add waits until the row in its `after_outbox_id` is done or cancelled (a person is in a campaign once, §3).
 * - One batch per list and op, up to 500 people. Each batch is one write, and takes one slot of the write counter
 *   (at most 8 a minute: GoFunnel allows 10 writes a minute per key, §1).
 * - The Idempotency-Key `lsengine-<op>-<first outbox id>-<count>` is saved with the rows before the request, so a
 *   batch whose answer never came is sent again with the same key and the same rows.
 * - Stale adds (the member already left the list) and removes of a phone another active member on that list still
 *   has in the dialer are cancelled, never sent.
 */

import type { ListId } from "../src/lib/engine/lists.js";
import type { DialerStatus } from "./engineRunPlan.js";
import { phoneKey } from "./engineRunPlan.js";

/** The dialer's limits: 1,000 people per add, 500 per remove. 500 for both keeps batches alike. */
export const BATCH_SIZE = 500;
/** Writes a minute the engine allows itself (GoFunnel: 10 per key). */
export const WRITE_CAP = 8;
/** After this many tries a row is `failed`, then tried again every hour. */
export const MAX_ATTEMPTS = 10;
export const FAILED_RETRY_MS = 60 * 60_000;
/** A send whose answer never came (timeout, network, the dialer's 5xx) is tried again, same key, after this. */
export const IN_FLIGHT_RETRY_MS = 60_000;
/** 429 without Retry-After. */
export const RATE_LIMIT_WAIT_MS = 60_000;
/** The request timeout (§5.5): past it, the request counts as still running. */
export const SEND_TIMEOUT_MS = 110_000;

export type Op = "add" | "remove";
export type OutboxState = "pending" | "sending" | "done" | "failed" | "cancelled";

/** One open outbox row, with its member and list. */
export interface OutboxRow {
  id: number;
  member_id: number;
  op: Op;
  phone10: string | null;
  after_outbox_id: number | null;
  batch_key: string | null;
  state: "pending" | "sending" | "failed";
  attempts: number;
  list_id: ListId;
  /** The member has left the list. */
  member_exited: boolean;
}

export interface SendContext {
  /** The state of every row named in an `after_outbox_id` (a row missing here counts as not done). */
  afterStates: ReadonlyMap<number, OutboxState>;
  /** Lists whose sends are on (live, CRM_DIALER_SENDS, sync_enabled, a GoFunnel list id). */
  sendableLists: ReadonlySet<ListId>;
  /** List order (`crm_engine_lists.sort`). */
  sortOf: ReadonlyMap<ListId, number>;
  /** `phoneKey(list, phone10)` → ids of the ACTIVE members that have it in the dialer or on its way there. */
  activeInDialer: ReadonlyMap<string, readonly number[]>;
}

export interface Batch {
  op: Op;
  listId: ListId;
  rows: OutboxRow[];
  /** The Idempotency-Key. */
  key: string;
  /** Sent before with this key and no answer came: send it again unchanged. */
  resend: boolean;
}

export interface SendPlan {
  cancel: { id: number; reason: string }[];
  /** Adds of a phone another add on the same list already carries: done without a send, `in_dialer` (shared phone). */
  shared: number[];
  batches: Batch[];
}

/** `lsengine-<op>-<first outbox id>-<count>`; from the second try on, `-r<try>` so a re-formed batch never reuses an old key. */
export function idempotencyKey(op: Op, firstId: number, count: number, attempt: number): string {
  return `lsengine-${op}-${firstId}-${count}${attempt > 0 ? `-r${attempt}` : ""}`;
}

/** Urgent first, then Webinar Direct, then by list order. */
export function listPriority(listId: ListId, sortOf: ReadonlyMap<ListId, number>): number {
  if (listId === "urgent") return -2;
  if (listId === "web_direct") return -1;
  return sortOf.get(listId) ?? 1000;
}

const DONE = new Set<OutboxState>(["done", "cancelled"]);

export function planSends(rows: readonly OutboxRow[], ctx: SendContext): SendPlan {
  const cancel: SendPlan["cancel"] = [];
  const shared: number[] = [];
  const addedPhones = new Set<string>();
  const resends = new Map<string, OutboxRow[]>();
  const fresh = new Map<string, OutboxRow[]>();

  for (const row of rows) {
    if (row.op === "add" && row.member_exited) {
      // In flight already: it can't be taken back; its member's remove waits for it (after_outbox_id).
      if (row.state !== "sending") cancel.push({ id: row.id, reason: "stale add: the member left the list" });
      else push(resends, row.batch_key ?? `row-${row.id}`, row);
      continue;
    }
    if (!row.phone10) {
      cancel.push({ id: row.id, reason: "no phone" });
      continue;
    }
    const users = ctx.activeInDialer.get(phoneKey(row.list_id, row.phone10)) ?? [];
    // Its own member counts only once it left; a member re-added after an old copy (already_on_list) is still on.
    if (row.op === "remove" && row.state !== "sending" && users.some((id) => id !== row.member_id)) {
      cancel.push({ id: row.id, reason: "another active member on this list still has this phone" });
      continue;
    }
    if (!ctx.sendableLists.has(row.list_id)) continue;
    if (row.state === "sending" && row.batch_key) {
      push(resends, row.batch_key, row);
      continue;
    }
    if (row.after_outbox_id !== null && !DONE.has(ctx.afterStates.get(row.after_outbox_id) ?? "pending")) continue;
    if (row.op === "add") {
      const key = phoneKey(row.list_id, row.phone10);
      if (addedPhones.has(key)) {
        shared.push(row.id);
        continue;
      }
      addedPhones.add(key);
    }
    push(fresh, `${row.op}:${row.list_id}`, row);
  }

  const batches: Batch[] = [];
  for (const [key, group] of resends) {
    const first = group[0]!;
    batches.push({ op: first.op, listId: first.list_id, rows: sortById(group), key, resend: true });
  }
  const order = [...fresh.values()].sort((a, b) => {
    const [x, y] = [a[0]!, b[0]!];
    if (x.op !== y.op) return x.op === "remove" ? -1 : 1;
    return listPriority(x.list_id, ctx.sortOf) - listPriority(y.list_id, ctx.sortOf);
  });
  for (const group of order) {
    const sorted = sortById(group);
    for (let i = 0; i < sorted.length; i += BATCH_SIZE) {
      const part = sorted.slice(i, i + BATCH_SIZE);
      const first = part[0]!;
      const attempt = Math.max(...part.map((r) => r.attempts));
      batches.push({ op: first.op, listId: first.list_id, rows: part, key: idempotencyKey(first.op, first.id, part.length, attempt), resend: false });
    }
  }
  return { cancel, shared, batches };
}

function push<T>(map: Map<string, T[]>, key: string, value: T) {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}
const sortById = (rows: OutboxRow[]) => [...rows].sort((a, b) => a.id - b.id);

// --- The write counter (crm_sync_state 'engine-writes': { minute, used }) ---

export interface WriteCounter {
  minute: string | null;
  used: number;
}

/**
 * One slot of the write counter: a new minute starts at 1, the same minute counts up to `cap`. Null: no slot left
 * this minute. engineSync.ts does the same in ONE conditional UPDATE, so two runs can't both take the last slot.
 */
export function takeSlot(counter: WriteCounter | null, minute: string, cap = WRITE_CAP): WriteCounter | null {
  if (!counter || counter.minute !== minute) return { minute, used: 1 };
  return counter.used < cap ? { minute, used: counter.used + 1 } : null;
}

// --- Answers ---

export type Decision =
  /** 2xx: read the answer. */
  | { kind: "done" }
  /** 409 with Retry-After: the first request with this key is still running. Same key, later. */
  | { kind: "wait"; nextAttemptAt: number }
  /** No answer (timeout, network, the dialer's 5xx): it may have run. Same key, later. */
  | { kind: "in_flight"; nextAttemptAt: number }
  /** 422 (key reused with another body) or 429 (nothing was done): re-form the batch with a new key. */
  | { kind: "retry"; nextAttemptAt: number }
  /** Refused (409 without Retry-After, other 4xx), or out of tries: `failed`, tried again every hour. */
  | { kind: "failed"; nextAttemptAt: number };

/**
 * What to do after a send. `status` null = no answer came (thrown). `attempts` counts this try.
 */
export function decide(status: number | null, retryAfter: number | null | undefined, attempts: number, now: number): Decision {
  if (status !== null && status >= 200 && status < 300) return { kind: "done" };
  const tooMany = attempts >= MAX_ATTEMPTS;
  const failed: Decision = { kind: "failed", nextAttemptAt: now + FAILED_RETRY_MS };
  if (status === 409) {
    if (retryAfter === null || retryAfter === undefined) return failed;
    return tooMany ? failed : { kind: "wait", nextAttemptAt: now + retryAfter * 1000 };
  }
  if (tooMany) return failed;
  if (status === null || status >= 500) return { kind: "in_flight", nextAttemptAt: now + IN_FLIGHT_RETRY_MS };
  if (status === 422) return { kind: "retry", nextAttemptAt: now };
  if (status === 429) return { kind: "retry", nextAttemptAt: now + (retryAfter !== null && retryAfter !== undefined ? retryAfter * 1000 : RATE_LIMIT_WAIT_MS) };
  return failed;
}

/** What the dialer said about one person in an add batch. */
export interface AddOutcome {
  index: number;
  status: Extract<DialerStatus, "in_dialer" | "not_in_dialer">;
  /** The dialer's words for why it held the person back (its message, else its reason code), shown on the chip. */
  reason: string | null;
}

/** Per person: held back (suppressed or rejected, with the reason) or in the dialer. Plus how many were already on the list. */
export function readAddAnswer(answer: unknown, size: number): { outcomes: AddOutcome[]; alreadyOnList: number } {
  const a = (answer ?? {}) as { suppressed_contacts?: unknown; rejected?: unknown; already_on_list?: unknown };
  const held = new Map<number, string>();
  for (const rows of [a.suppressed_contacts, a.rejected]) {
    for (const raw of Array.isArray(rows) ? rows : []) {
      const r = (raw ?? {}) as { index?: unknown; reason?: unknown; message?: unknown };
      if (typeof r.index !== "number" || r.index < 0 || r.index >= size || held.has(r.index)) continue;
      const words = typeof r.message === "string" && r.message.trim() ? r.message : typeof r.reason === "string" && r.reason ? r.reason : "The dialer didn't take this number.";
      held.set(r.index, words.trim().slice(0, 500));
    }
  }
  const outcomes: AddOutcome[] = [];
  for (let i = 0; i < size; i++) {
    const reason = held.get(i);
    outcomes.push(reason ? { index: i, status: "not_in_dialer", reason } : { index: i, status: "in_dialer", reason: null });
  }
  const already = typeof a.already_on_list === "number" && a.already_on_list > 0 ? Math.floor(a.already_on_list) : 0;
  return { outcomes, alreadyOnList: already };
}

/**
 * `already_on_list` on a new membership → remove, then add again (§5.5): the copy on the list is an old one, whose
 * cadence may be finished. The dialer only gives a count, so which people it means:
 * - every person who went in, when the count says all of them;
 * - else the people whose phone an earlier membership on this list left in the dialer (`stale`), when that matches;
 * - else the one person, in a batch of one.
 * Otherwise none (logged): a person re-added once already is never re-added again (`readded`).
 */
export function alreadyOnListToRedo(
  people: readonly { index: number; inDialer: boolean; stale: boolean; readded: boolean }[],
  count: number,
): number[] {
  if (count <= 0) return [];
  const candidates = people.filter((p) => p.inDialer && !p.readded);
  const inDialer = people.filter((p) => p.inDialer);
  if (inDialer.length === count) return candidates.map((p) => p.index);
  const stale = inDialer.filter((p) => p.stale);
  if (stale.length === count) return stale.filter((p) => !p.readded).map((p) => p.index);
  if (people.length === 1) return candidates.map((p) => p.index);
  return [];
}

// --- What an add sends ---

export interface ContactInput {
  leadId: string;
  phone10: string;
  leadName: string;
  contactName: string;
  email: string;
  source: string | null;
  optedInto: string | null;
  path: string | null;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const cut = (s: string, n: number) => Array.from(s.trim()).slice(0, n).join("");

/** One person as POST /lists/{id}/contacts takes it. Fields on every add (§5.5): CRM lead id, Source, Opted into, Path. */
export function contactFor(c: ContactInput) {
  const name = cut(c.contactName, 200) || cut(c.leadName, 200);
  const [first, ...rest] = name ? name.split(/\s+/) : [];
  const fields: Record<string, string> = { "CRM lead id": c.leadId };
  if (c.source?.trim()) fields.Source = cut(c.source, 200);
  if (c.optedInto?.trim()) fields["Opted into"] = cut(c.optedInto, 200);
  if (c.path) fields.Path = c.path;
  return {
    phone: `+1${c.phone10}`,
    ...(first ? { first_name: cut(first, 100) } : {}),
    ...(rest.length ? { last_name: cut(rest.join(" "), 100) } : {}),
    ...(EMAIL.test(c.email.trim()) ? { email: cut(c.email, 254) } : {}),
    fields,
  };
}

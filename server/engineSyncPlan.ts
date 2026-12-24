/**
 * The rules of the list engine's sender (server/engineSync.ts), plan §5.5: which outbox rows go to the dialer next,
 * in what batches and order, under which Idempotency-Key, and what each answer means. No database and no network,
 * so it is all unit-tested (engineSyncPlan.test.ts).
 *
 * - Removes before adds; then Urgent first, then Webinar Direct, then the rest by list order (§5.1).
 * - An add waits until the row in its `after_outbox_id` is done or cancelled (a person is in a campaign once, §3).
 * - One batch per list and op, up to 500 people. Each batch is one write, and takes one slot of the write counter
 *   (at most 8 in any 60 seconds, 2 of them kept for Urgent: GoFunnel allows 10 writes a minute per key, §1).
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
/** Writes the engine allows itself in any 60 seconds (GoFunnel: 10 a minute per key). */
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
  /** Lists whose ADDS go (live, CRM_DIALER_SENDS, sync_enabled, a GoFunnel list id). */
  sendableLists: ReadonlySet<ListId>;
  /**
   * Lists whose REMOVES go: every list with a GoFunnel list id while live with CRM_DIALER_SENDS, sync_enabled or
   * not, so switching a list off (a rollback) never strands people in the dialer.
   */
  removableLists: ReadonlySet<ListId>;
  /** List order (`crm_engine_lists.sort`). */
  sortOf: ReadonlyMap<ListId, number>;
  /** `phoneKey(list, phone10)` → ids of the ACTIVE members that have it in the dialer or on its way there. */
  activeInDialer: ReadonlyMap<string, readonly number[]>;
  /** Start of every new Idempotency-Key, per environment (`lsengine-production`, `lsengine-preview`, …). */
  keyPrefix: string;
}

export interface Batch {
  op: Op;
  listId: ListId;
  rows: OutboxRow[];
  /** The Idempotency-Key. */
  key: string;
  /** Sent before with this key and no answer came: send it again unchanged. */
  resend: boolean;
  /** An Urgent add, or a remove an Urgent add waits for: may use the write slots kept for Urgent. */
  urgent: boolean;
}

export interface SendPlan {
  cancel: { id: number; reason: string }[];
  /** Adds of a phone another add on the same list already carries: done without a send, `in_dialer` (shared phone). */
  shared: number[];
  batches: Batch[];
}

/** The environment part of the key prefix (VERCEL_ENV: production / preview / development; else local). */
export function keyPrefix(vercelEnv: string | undefined): string {
  const env = (vercelEnv ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "") || "local";
  return `lsengine-${env}`;
}

/** `<prefix>-<op>-<first outbox id>-<count>`; from the second try on, `-r<try>` so a re-formed batch never reuses an old key. */
export function idempotencyKey(op: Op, firstId: number, count: number, attempt: number, prefix = "lsengine"): string {
  return `${prefix}-${op}-${firstId}-${count}${attempt > 0 ? `-r${attempt}` : ""}`;
}

/** Urgent first, then Webinar Direct, then by list order. */
export function listPriority(listId: ListId, sortOf: ReadonlyMap<ListId, number>): number {
  if (listId === "urgent") return -2;
  if (listId === "web_direct") return -1;
  return sortOf.get(listId) ?? 1000;
}

const DONE = new Set<OutboxState>(["done", "cancelled"]);

/**
 * Send order (§5.1, review B3): an Urgent lead has only 3 minutes, and the counter allows 8 writes a minute, so
 * 1. batches sent before with no answer (same key);
 * 2. the removes an Urgent add waits for (a person is in a campaign once);
 * 3. Urgent adds;
 * 4. every other remove;
 * 5. Webinar Direct adds, then the other adds by list order.
 */
export function planSends(rows: readonly OutboxRow[], ctx: SendContext): SendPlan {
  const cancel: SendPlan["cancel"] = [];
  const shared: number[] = [];
  const addedPhones = new Set<string>();
  const resends = new Map<string, OutboxRow[]>();
  const fresh = new Map<string, { rank: number; rows: OutboxRow[] }>();
  const urgentWaitsOn = new Set(rows.filter((r) => r.op === "add" && r.list_id === "urgent" && r.after_outbox_id !== null).map((r) => r.after_outbox_id!));
  const opens = (row: OutboxRow) => (row.op === "add" ? ctx.sendableLists : ctx.removableLists).has(row.list_id);

  for (const row of rows) {
    if (row.op === "add" && row.member_exited) {
      // In flight already: it can't be taken back; its member's remove waits for it (after_outbox_id).
      if (row.state !== "sending") cancel.push({ id: row.id, reason: "stale add: the member left the list" });
      else if (opens(row)) push(resends, row.batch_key ?? `row-${row.id}`, row);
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
    if (!opens(row)) continue;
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
    const rank = row.op === "remove" ? (urgentWaitsOn.has(row.id) ? 2 : 4) : row.list_id === "urgent" ? 3 : row.list_id === "web_direct" ? 5 : 6;
    const group = `${rank}:${row.op}:${row.list_id}`;
    const g = fresh.get(group);
    if (g) g.rows.push(row);
    else fresh.set(group, { rank, rows: [row] });
  }

  const batches: Batch[] = [];
  for (const [key, group] of resends) {
    const first = group[0]!;
    const urgent = first.list_id === "urgent" || group.some((r) => urgentWaitsOn.has(r.id));
    batches.push({ op: first.op, listId: first.list_id, rows: sortById(group), key, resend: true, urgent });
  }
  const order = [...fresh.values()].sort((a, b) => a.rank - b.rank || listPriority(a.rows[0]!.list_id, ctx.sortOf) - listPriority(b.rows[0]!.list_id, ctx.sortOf));
  for (const { rank, rows: group } of order) {
    const sorted = sortById(group);
    for (let i = 0; i < sorted.length; i += BATCH_SIZE) {
      const part = sorted.slice(i, i + BATCH_SIZE);
      const first = part[0]!;
      const attempt = Math.max(...part.map((r) => r.attempts));
      batches.push({
        op: first.op,
        listId: first.list_id,
        rows: part,
        key: idempotencyKey(first.op, first.id, part.length, attempt, ctx.keyPrefix),
        resend: false,
        urgent: rank <= 3,
      });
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

// --- The write counter (crm_sync_state 'engine-writes': { sent: [ISO times of the last 60 seconds' writes] }) ---

/** Write slots only Urgent may use: everything else stops at WRITE_CAP - URGENT_RESERVE in any 60 seconds. */
export const URGENT_RESERVE = 2;
export const WINDOW_MS = 60_000;

/** The most writes this batch may bring the last 60 seconds to. */
export const slotLimit = (urgent: boolean) => (urgent ? WRITE_CAP : WRITE_CAP - URGENT_RESERVE);

/**
 * One slot of the write counter, over a rolling 60-second window (two bursts either side of a minute boundary
 * can't add up past the cap). Returns the window with this write added, or null when it is full. engineSync.ts
 * does the same in ONE conditional UPDATE, so two runs can't both take the last slot.
 */
export function takeSlot(sent: readonly string[] | null | undefined, now: number, limit = WRITE_CAP): string[] | null {
  const recent = (sent ?? []).filter((t) => Date.parse(t) > now - WINDOW_MS);
  return recent.length < limit ? [...recent, new Date(now).toISOString()] : null;
}

/** The people of an add batch: on a resend, exactly those saved when it was first sent (review M3), never rebuilt. */
export function addContacts<C>(rows: readonly { id: number }[], saved: ReadonlyMap<number, C | undefined>, fresh: ReadonlyMap<number, C>): C[] {
  const all = rows.every((r) => saved.get(r.id) !== undefined);
  return rows.map((r) => (all ? saved.get(r.id)! : fresh.get(r.id)!));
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
export type DialerContact = ReturnType<typeof contactFor>;

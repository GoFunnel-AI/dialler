/**
 * The CRM's records live in Supabase (one table per kind, see
 * supabase/migrations/20261221210000_crm_records.sql); this keeps the
 * browser's copy and the database in step.
 *
 * - `loadEntities()` reads every record once at sign-in.
 * - `CrmSync.push(state)` is called after every state change: it compares the
 *   state's records to the last copy it knows the database has (by object
 *   identity — the app updates records immutably, so an untouched record keeps
 *   its object) and saves only what changed. Saves are batched, retried with
 *   back-off, and report their status.
 * - Changes other people make arrive over Supabase Realtime and are merged into
 *   the state. Each save carries this tab's id (`writer`), so a tab skips the
 *   echo of its own saves.
 * - Realtime doesn't replay what it sent while the connection was down (a
 *   laptop asleep, wifi gone), and people stay signed in for days, so every
 *   reconnect reads the records again and merges what was missed (`catchUp`).
 */

import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import {
  KEYS,
  SYNCED_TABLES,
  diffEntities,
  missedChanges,
  emptyEntities,
  sortEntity,
  type Entities,
  type Known,
  type Pending,
  type Rec,
  type SyncedKey,
} from "./crmRecords";

export { emptyEntities, sortEntity, type Entities, type SyncedKey };

const PAGE = 1000;
const FLUSH_DELAY_MS = 250;
const MAX_BACKOFF_MS = 30_000;
const CATCH_UP_RETRY_MS = 15_000;

/** This browser tab, so it can skip realtime echoes of its own saves. */
export const TAB_ID = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `tab-${Date.now()}`;

export type SyncStatus = "idle" | "loading" | "saved" | "saving" | "error";

async function loadTable(table: string): Promise<Rec[]> {
  const out: Rec[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from(table)
      .select("id, data")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`Could not load ${table}: ${error.message}`);
    for (const row of data ?? []) out.push({ ...(row.data as object), id: row.id as string });
    if (!data || data.length < PAGE) return out;
  }
}

/** Every record the signed-in person can see. */
export async function loadEntities(): Promise<Entities> {
  // Without a session (its refresh failed: no network yet) the database answers
  // with no rows, which would look like an empty CRM.
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Not connected yet");
  const lists = await Promise.all(KEYS.map((key) => loadTable(SYNCED_TABLES[key])));
  const out = emptyEntities();
  KEYS.forEach((key, i) => {
    (out as Record<SyncedKey, Rec[]>)[key] = sortEntity(key, lists[i] as never) as Rec[];
  });
  return out;
}

export interface CrmSyncHandlers {
  /** Merge another person's change into the state (`rec` null = deleted). */
  apply: (key: SyncedKey, id: string, rec: Rec | null) => void;
  /** Merge many at once (after a reconnect), as one change to the state. */
  applyAll: (changes: Pending[]) => void;
  status: (status: SyncStatus, detail?: string) => void;
  /** The database refused a change (a rule, not a network problem): it has
   *  been undone here, and `message` says why. */
  refused: (message: string) => void;
}

/** A refusal by the database's own rules: retrying would not help. */
function isRefusal(error: { code?: string } | null): boolean {
  return Boolean(error?.code && /^(P0001|42501|23\d{3}|22\d{3})$/.test(error.code));
}

export class CrmSync {
  /** The database's copy, as this tab last knew it: id → the exact object. */
  private known: Known = new Map(KEYS.map((k) => [k, new Map()]));
  private pending = new Map<string, Pending>();
  private timer: number | null = null;
  private backoff = 0;
  private flushing = false;
  private channel: RealtimeChannel | null = null;
  private stopped = false;
  /** Records `saveNow` is sending right now. */
  private direct = new Set<string>();
  private joined = false;
  private catchingUp = false;
  private catchUpAgain = false;
  private catchUpTimer: number | null = null;

  constructor(private handlers: CrmSyncHandlers) {}

  /** Start from what was just loaded (that is what the database has). */
  seed(entities: Entities) {
    for (const key of KEYS) {
      const map = new Map<string, Rec>();
      for (const rec of entities[key] as Rec[]) map.set(rec.id, rec);
      this.known.set(key, map);
    }
    this.subscribe();
    this.handlers.status("saved");
  }

  /** Queue a save for every record that differs from the database's copy. */
  push(state: Entities) {
    if (this.stopped) return;
    const changes = diffEntities(this.known, state);
    for (const c of changes) this.pending.set(`${c.key}:${c.id}`, c);
    if (changes.length) this.schedule(FLUSH_DELAY_MS);
  }

  /** Stop listening; changes not saved yet are still sent (one last try). */
  stop() {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = null;
    if (this.catchUpTimer) window.clearTimeout(this.catchUpTimer);
    if (this.channel) void supabase.removeChannel(this.channel);
    this.channel = null;
    if (this.pending.size) void this.flush(true);
    this.stopped = true;
  }

  private schedule(ms: number) {
    if (this.timer) window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.flush(), ms);
  }

  private async flush(final = false) {
    this.timer = null;
    if (this.flushing || (this.stopped && !final) || this.pending.size === 0) return;
    this.flushing = true;
    const batch = new Map(this.pending);
    this.handlers.status("saving");
    try {
      for (const key of KEYS) {
        const table = SYNCED_TABLES[key];
        const items = [...batch.values()].filter((p) => p.key === key);
        const rows = items.filter((p) => p.rec).map((p) => ({ id: p.rec!.id, data: p.rec, writer: TAB_ID }));
        const gone = items.filter((p) => !p.rec).map((p) => p.id);
        for (let i = 0; i < rows.length; i += 500) {
          const chunk = rows.slice(i, i + 500);
          const { error } = await supabase.from(table).upsert(chunk);
          if (!error) continue;
          if (!isRefusal(error)) throw new Error(error.message);
          // One record was refused: save the rest one by one, undo the refused.
          for (const row of chunk) {
            const one = await supabase.from(table).upsert(row);
            if (!one.error) continue;
            if (!isRefusal(one.error)) throw new Error(one.error.message);
            await this.undo(key, row.id);
            this.handlers.refused(one.error.message);
          }
        }
        if (gone.length) {
          const { data, error } = await supabase.from(table).delete().in("id", gone).select("id");
          if (error && !isRefusal(error)) throw new Error(error.message);
          // Rows the rules kept (only admins delete most records) come back.
          const deleted = new Set((data ?? []).map((r: { id: string }) => r.id));
          const kept = gone.filter((id) => !deleted.has(id));
          for (const id of kept) await this.undo(key, id);
          if (kept.length) this.handlers.refused("Only an admin can delete that.");
        }
      }
      // Saved: drop what was sent, unless it changed again meanwhile.
      for (const [k, sent] of batch) if (this.pending.get(k) === sent) this.pending.delete(k);
      this.backoff = 0;
      this.handlers.status(this.pending.size ? "saving" : "saved");
    } catch (err) {
      this.backoff = Math.min(MAX_BACKOFF_MS, this.backoff ? this.backoff * 2 : 1000);
      this.handlers.status("error", err instanceof Error ? err.message : String(err));
    } finally {
      this.flushing = false;
    }
    if (this.pending.size && !this.stopped) this.schedule(this.backoff || FLUSH_DELAY_MS);
  }

  /**
   * Save one record right away and wait for the database's answer, for steps
   * that must not go ahead on a change the rules refuse (claiming a lead before
   * dialing it). true: saved, or queued to retry after a network problem.
   * false: refused; the database's copy is put back and `refused` reported.
   * Call it before putting `rec` into the state, so the state's change isn't
   * queued a second time.
   */
  async saveNow(key: SyncedKey, rec: Rec): Promise<boolean> {
    if (this.stopped) return false;
    const k = `${key}:${rec.id}`;
    this.direct.add(k);
    try {
      return await this.sendNow(k, key, rec);
    } finally {
      this.direct.delete(k);
    }
  }

  private async sendNow(k: string, key: SyncedKey, rec: Rec): Promise<boolean> {
    this.known.get(key)!.set(rec.id, rec);
    this.pending.delete(k);
    // A batch already on its way may hold an older copy: let it land first.
    for (let i = 0; this.flushing && i < 200; i++) await new Promise((r) => setTimeout(r, 25));
    const { error } = await supabase.from(SYNCED_TABLES[key]).upsert({ id: rec.id, data: rec, writer: TAB_ID });
    if (!error) return true;
    if (isRefusal(error)) {
      try {
        await this.undo(key, rec.id);
      } catch {
        /* the next load shows the database's copy */
      }
      this.handlers.refused(error.message);
      return false;
    }
    if (!this.pending.has(k)) this.pending.set(k, { key, id: rec.id, rec });
    this.handlers.status("error", error.message);
    this.schedule(this.backoff || FLUSH_DELAY_MS);
    return true;
  }

  /** Put back the database's copy of one record after a refused change. */
  private async undo(key: SyncedKey, id: string) {
    const { data, error } = await supabase.from(SYNCED_TABLES[key]).select("id, data").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    const known = this.known.get(key)!;
    const rec: Rec | null = data ? { ...(data.data as object), id } : null;
    if (rec) known.set(id, rec);
    else known.delete(id);
    this.handlers.apply(key, id, rec);
  }

  /** Reads everything again and merges what this tab missed while it was cut off. */
  private async catchUp() {
    if (this.catchingUp) {
      this.catchUpAgain = true;
      return;
    }
    this.catchingUp = true;
    this.catchUpAgain = false;
    if (this.catchUpTimer) window.clearTimeout(this.catchUpTimer);
    this.catchUpTimer = null;
    const before: Known = new Map(KEYS.map((k) => [k, new Map(this.known.get(k))]));
    // Being saved when the read began: it may have read the copy from before.
    const sending = new Set([...this.pending.keys(), ...this.direct]);
    let ok = false;
    try {
      const loaded = await loadEntities();
      if (this.stopped) return;
      const busy = (key: SyncedKey, id: string) => {
        const k = `${key}:${id}`;
        return sending.has(k) || this.pending.has(k) || this.direct.has(k);
      };
      const missed = missedChanges(this.known, before, loaded, busy);
      if (missed.length) this.handlers.applyAll(missed);
      ok = true;
    } catch (err) {
      console.warn("[crm] could not catch up yet", err);
    } finally {
      this.catchingUp = false;
      if (!this.stopped && (!ok || this.catchUpAgain)) {
        this.catchUpTimer = window.setTimeout(() => void this.catchUp(), ok ? 0 : CATCH_UP_RETRY_MS);
      }
    }
  }

  private subscribe() {
    if (this.channel) return;
    let channel = supabase.channel(`crm-${TAB_ID}`);
    for (const key of KEYS) {
      channel = channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table: SYNCED_TABLES[key] },
        (payload) => {
          const row = (payload.eventType === "DELETE" ? payload.old : payload.new) as {
            id?: string;
            data?: object;
            writer?: string | null;
          };
          if (!row?.id) return;
          if (payload.eventType !== "DELETE" && row.writer === TAB_ID) return;
          // Never overwrite a change of ours that hasn't been saved yet.
          if (this.pending.has(`${key}:${row.id}`)) return;
          const known = this.known.get(key)!;
          if (payload.eventType === "DELETE") {
            if (!known.has(row.id)) return;
            known.delete(row.id);
            this.handlers.apply(key, row.id, null);
            return;
          }
          const rec: Rec = { ...(row.data ?? {}), id: row.id };
          known.set(row.id, rec);
          this.handlers.apply(key, row.id, rec);
        },
      );
    }
    this.channel = channel.subscribe((status) => {
      if (status !== "SUBSCRIBED" || this.stopped) return;
      // The first time everything was just loaded; after that it's a reconnect.
      if (this.joined) void this.catchUp();
      this.joined = true;
    });
  }
}

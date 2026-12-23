/**
 * The CRM's shared records: which table each kind lives in, the order each
 * list is kept in, and how to tell what changed. No network here (see
 * ./crmSync.ts for loading and saving), so it can be unit tested.
 */

import type { CrmState } from "../types";

export const SYNCED_TABLES = {
  leads: "crm_leads",
  contacts: "crm_contacts",
  opportunities: "crm_opportunities",
  tasks: "crm_tasks",
  activities: "crm_activities",
  conversations: "crm_conversations",
  chat: "crm_chat_messages",
  notifications: "crm_notifications",
} as const;

export type SyncedKey = keyof typeof SYNCED_TABLES;
export type Entities = Pick<CrmState, SyncedKey>;
export type Rec = { id: string };

export const KEYS = Object.keys(SYNCED_TABLES) as SyncedKey[];
export function emptyEntities(): Entities {
  return {
    leads: [],
    contacts: [],
    opportunities: [],
    tasks: [],
    activities: [],
    conversations: [],
    chat: [],
    notifications: [],
  };
}

const time = (iso: string | undefined) => {
  const ms = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(ms) ? ms : 0;
};

/** The order each list is kept in (the screens read them in this order). */
export function sortEntity<K extends SyncedKey>(key: K, list: Entities[K]): Entities[K] {
  const items = [...list] as Rec[];
  const by = (pick: (r: never) => string | undefined, dir: 1 | -1) =>
    items.sort((a, b) => dir * (time(pick(a as never)) - time(pick(b as never))) || a.id.localeCompare(b.id));
  switch (key) {
    case "leads":
      by((r: { createdAt?: string }) => r.createdAt, -1);
      break;
    case "activities":
    case "notifications":
      by((r: { at?: string }) => r.at, -1);
      break;
    case "chat":
      by((r: { at?: string }) => r.at, 1);
      break;
    case "tasks":
      by((r: { dueAt?: string }) => r.dueAt, 1);
      break;
    case "opportunities":
      by((r: { setAt?: string }) => r.setAt, -1);
      break;
    default:
      items.sort((a, b) => a.id.localeCompare(b.id));
  }
  return items as Entities[K];
}

export type Pending = { key: SyncedKey; id: string; rec: Rec | null };
export type Known = Map<SyncedKey, Map<string, Rec>>;

/**
 * What changed in the database while this tab wasn't hearing about it:
 * `loaded` is everything read just now, `before` what the tab knew when that
 * read began. A record saved here, or heard of, since then (`known` holds
 * another object now) or still on its way out (`busy`) is left alone: the read
 * may be older. Updates `known`; the caller puts the changes on screen.
 */
export function missedChanges(
  known: Known,
  before: Known,
  loaded: Entities,
  busy: (key: SyncedKey, id: string) => boolean,
): Pending[] {
  const out: Pending[] = [];
  for (const key of KEYS) {
    const now = known.get(key) ?? new Map<string, Rec>();
    known.set(key, now);
    const then = before.get(key) ?? new Map<string, Rec>();
    const untouched = (id: string) => now.get(id) === then.get(id) && !busy(key, id);
    const seen = new Set<string>();
    for (const rec of loaded[key] as Rec[]) {
      seen.add(rec.id);
      if (!untouched(rec.id) || sameJson(now.get(rec.id), rec)) continue;
      now.set(rec.id, rec);
      out.push({ key, id: rec.id, rec });
    }
    for (const id of [...then.keys()]) {
      if (seen.has(id) || !now.has(id) || !untouched(id)) continue;
      now.delete(id);
      out.push({ key, id, rec: null });
    }
  }
  return out;
}

/** Same content, whatever the order of the fields (Postgres reorders them). */
function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  // A field set to undefined is not saved, so it counts as absent.
  const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
  for (const k of keys) if (!sameJson(x[k], y[k])) return false;
  return true;
}

/**
 * What to save so the database matches `state`: every record whose object is
 * not the one `known` holds (added or changed), and every id `known` has that
 * `state` no longer does (deleted, rec null). Updates `known` to match.
 */
export function diffEntities(known: Known, state: Entities): Pending[] {
  const out: Pending[] = [];
  for (const key of KEYS) {
    let map = known.get(key);
    if (!map) known.set(key, (map = new Map()));
    const seen = new Set<string>();
    for (const rec of state[key] as Rec[]) {
      seen.add(rec.id);
      if (map.get(rec.id) === rec) continue;
      map.set(rec.id, rec);
      out.push({ key, id: rec.id, rec });
    }
    for (const id of [...map.keys()]) {
      if (seen.has(id)) continue;
      map.delete(id);
      out.push({ key, id, rec: null });
    }
  }
  return out;
}

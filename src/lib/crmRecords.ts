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

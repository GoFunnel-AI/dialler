/**
 * Fast lookups in the CRM's lists: a lead's contacts, sets, tasks or activity,
 * and a record by its id. Searching the whole list for every lead is fine with
 * a hundred leads and freezes the page with ten thousand.
 *
 * The index is built once per list and kept until the list itself is replaced:
 * the app never changes a list in place, it makes a new one.
 */

const leadIndexes = new WeakMap<readonly object[], Map<string, object[]>>();
const idIndexes = new WeakMap<readonly object[], Map<string, object>>();

const NONE: readonly never[] = Object.freeze([]);

/** The records of one lead, in the list's own order. Never change the answer in place. */
export function forLead<T extends { leadId?: string }>(list: readonly T[], leadId: string): readonly T[] {
  let index = leadIndexes.get(list) as Map<string, T[]> | undefined;
  if (!index) {
    index = new Map();
    for (const rec of list) {
      if (rec.leadId === undefined) continue;
      const have = index.get(rec.leadId);
      if (have) have.push(rec);
      else index.set(rec.leadId, [rec]);
    }
    leadIndexes.set(list, index);
  }
  return index.get(leadId) ?? NONE;
}

/** The record with this id (the first one, like `find`). */
export function byId<T extends { id: string }>(list: readonly T[], id: string | undefined): T | undefined {
  if (id === undefined) return undefined;
  let index = idIndexes.get(list) as Map<string, T> | undefined;
  if (!index) {
    index = new Map();
    for (const rec of list) if (!index.has(rec.id)) index.set(rec.id, rec);
    idIndexes.set(list, index);
  }
  return index.get(id);
}

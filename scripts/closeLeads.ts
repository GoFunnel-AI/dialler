/**
 * Every lead in Close, oldest first, for the one-off scripts in this folder.
 * GET only (server/close.ts can do nothing else).
 *
 * Pages by date created rather than by offset, so it never runs into a cap on
 * how far Close lets a list skip. Leads created at the same moment are
 * stepped through by offset and never counted twice.
 */

import { closeGet } from "../server/close.js";

const PAGE = 200;

export async function* allCloseLeads<T extends { id: string; date_created: string }>(fields: string, limit = Infinity): AsyncGenerator<T> {
  const seen = new Set<string>();
  let cursor = "2000-01-01T00:00:00.000Z";
  let skip = 0;
  while (seen.size < limit) {
    const page = await closeGet<{ data: T[]; has_more: boolean }>("lead/", {
      query: `date_created >= "${cursor}" sort:date_created`,
      _fields: fields.includes("date_created") ? fields : `${fields},date_created`,
      _limit: String(PAGE),
      _skip: String(skip),
    });
    for (const lead of page.data) {
      if (seen.has(lead.id) || seen.size >= limit) continue;
      seen.add(lead.id);
      yield lead;
    }
    if (!page.has_more || !page.data.length) return;
    const last = new Date(page.data[page.data.length - 1]!.date_created).toISOString();
    if (last === cursor) skip += page.data.length;
    else {
      cursor = last;
      skip = 0;
    }
  }
}

/** `--name value` from the command line. */
export function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
export const flag = (name: string) => process.argv.includes(`--${name}`);

/**
 * One-off: give every CRM lead that came from Close its `close` copy (plan §5.3)
 * now, instead of waiting for each lead to change in Close.
 *
 *   npx tsx --env-file=.env scripts/closeCopyBackfill.ts            # dry run: reads, counts, writes nothing
 *   npx tsx --env-file=.env scripts/closeCopyBackfill.ts --limit 50 # dry run on the first 50 Close leads
 *   npx tsx --env-file=.env scripts/closeCopyBackfill.ts --apply    # writes the copies (owner's OK first)
 *
 * Close: GET only. CRM database (CRM_DATABASE_URL): read only unless --apply.
 * With --apply it writes only the lead's `close` key (and the same key in the
 * sync's snapshot), and only where the copy is still the one it read, so a
 * copy the minute sync wrote in the meantime is never replaced by an older one.
 * Every lead it writes shows up in open CRM tabs (Realtime), as any sync write.
 */

import type { CloseCopy } from "../src/types.js";
import { closeCopyOf, sameCopy, type CloseLead } from "../server/closePlan.js";
import { crmDb } from "../server/crmDb.js";
import { allCloseLeads, arg, flag } from "./closeLeads.js";

const APPLY = flag("apply");
const LIMIT = Number(arg("limit") ?? Infinity);
const CHUNK = 200;

async function main() {
  const db = crmDb();
  const links = await db<{ close_id: string; lead_id: string }[]>`select close_id, lead_id from crm_close_leads`;
  const leadOf = new Map(links.map((r) => [r.close_id, r.lead_id]));

  // The newest Close lead of each CRM lead wins, as the minute sync's latest read would.
  const copies = new Map<string, { copy: CloseCopy; updated: string }>();
  let read = 0;
  for await (const l of allCloseLeads<CloseLead>("id,status_label,date_updated,opportunities,custom", LIMIT)) {
    read++;
    const leadId = leadOf.get(l.id);
    if (!leadId) continue;
    const had = copies.get(leadId);
    if (!had || had.updated < l.date_updated) copies.set(leadId, { copy: closeCopyOf(l), updated: l.date_updated });
    if (read % 1000 === 0) console.error(`read ${read} Close leads`);
  }

  const ids = [...copies.keys()];
  const current = new Map<string, CloseCopy | null>();
  for (let i = 0; i < ids.length; i += 1000) {
    const rows = await db<{ id: string; close: CloseCopy | null }[]>`
      select id, data -> 'close' as close from crm_leads where id = any(${ids.slice(i, i + 1000)}::text[])
    `;
    for (const r of rows) current.set(r.id, r.close);
  }

  const toWrite: { id: string; close: CloseCopy; old: CloseCopy | null }[] = [];
  let same = 0;
  for (const [id, { copy }] of copies) {
    if (!current.has(id)) continue;
    const old = current.get(id) ?? null;
    if (sameCopy(copy, old ?? undefined)) same++;
    else toWrite.push({ id, close: copy, old });
  }

  const filled = (k: keyof CloseCopy) => [...copies.values()].filter(({ copy }) => (Array.isArray(copy[k]) ? copy[k].length : !!copy[k])).length;
  console.log(JSON.stringify({
    mode: APPLY ? "apply" : "dry run (nothing written)",
    closeLeadsRead: read,
    closeLeadsLinked: links.length,
    crmLeadsWithACloseLead: copies.size,
    crmLeadsDeletedInCrm: copies.size - current.size,
    copyAlreadyCurrent: same,
    copyToWrite: toWrite.length,
    withAValue: Object.fromEntries((["source", "campaignName", "funnelsEntered", "currentFunnel", "tags", "webinarPipeline", "webinarDate", "currentWebinar"] as const).map((k) => [k, filled(k)])),
    withADeal: [...copies.values()].filter(({ copy }) => copy.deals.length).length,
  }, null, 2));

  if (!APPLY) {
    await db.end();
    return;
  }
  let written = 0;
  for (let i = 0; i < toWrite.length; i += CHUNK) {
    const rows = toWrite.slice(i, i + CHUNK);
    const done = await db`
      update crm_leads l set data = l.data || jsonb_build_object('close', x.close), writer = 'server'
      from jsonb_to_recordset(${rows as never}::jsonb) as x(id text, close jsonb, old jsonb)
      where l.id = x.id and (l.data -> 'close') is not distinct from x.old
      returning l.id
    `;
    written += done.length;
    const snapshots = rows.map((r) => ({ lead_id: r.id, close: r.close }));
    await db`
      update crm_close_leads c set snapshot = c.snapshot || jsonb_build_object('close', x.close)
      from jsonb_to_recordset(${snapshots as never}::jsonb) as x(lead_id text, close jsonb)
      where c.lead_id = x.lead_id and c.close_id = x.close ->> 'id' and c.snapshot is not null
    `;
    console.error(`wrote ${written} of ${toWrite.length}`);
  }
  console.log(JSON.stringify({ written, skippedChangedMeanwhile: toWrite.length - written }));
  await db.end();
}

main().catch((err) => {
  console.error((err as Error)?.message ?? err);
  process.exit(1);
});

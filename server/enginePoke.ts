/**
 * "Look at this lead now": marks one lead in crm_engine_dirty so the list
 * engine re-checks it on its next tick instead of waiting (used right after a
 * claim is saved, plan §7 PR 7). The capture triggers mark it too; this only
 * makes sure, and is harmless when the engine is off (the tick consumes it).
 */

import { crmDb } from "./crmDb.js";
import { HttpError } from "./http.js";

/** The lead id from `{ leadId }`, or a 400. */
export function pokeLeadId(input: { leadId?: unknown }): string {
  const id = typeof input.leadId === "string" ? input.leadId.trim() : "";
  if (!id || id.length > 200) throw new HttpError(400, "invalid_request", "Send the lead's id as leadId.");
  return id;
}

/** Marks the lead dirty; false when there is no such lead (nothing is written). */
export async function pokeLead(leadId: string): Promise<boolean> {
  const db = crmDb();
  const rows = await db<{ lead_id: string }[]>`
    insert into crm_engine_dirty as d (lead_id)
    select l.id from crm_leads l where l.id = ${leadId}
    on conflict (lead_id) do update set marked_at = least(d.marked_at, excluded.marked_at)
    returning d.lead_id
  `;
  return rows.length > 0;
}

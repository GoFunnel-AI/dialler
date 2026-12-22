import type { Lead } from "../types";

type ClaimFields = Pick<Lead, "firstDialBy" | "firstDialUntil" | "nurtureClaimedBy" | "nurtureClaimedUntil">;

/** Who other than `me` holds this lead right now (first dial, then nurture), or null.
 *  The database applies the same rule (crm_guard_lead_claim). */
export function leadHolder(lead: ClaimFields, me: string, nowMs = Date.now()): string | null {
  if (lead.firstDialUntil && new Date(lead.firstDialUntil).getTime() > nowMs && lead.firstDialBy && lead.firstDialBy !== me) {
    return lead.firstDialBy;
  }
  if (lead.nurtureClaimedUntil && new Date(lead.nurtureClaimedUntil).getTime() > nowMs && lead.nurtureClaimedBy && lead.nurtureClaimedBy !== me) {
    return lead.nurtureClaimedBy;
  }
  return null;
}

/**
 * Booking a set on a lead nobody owns makes the booker its setter (and owner, if it has none),
 * so the set shows in Setter View, My Future Sets and the setter's numbers. Leads from the dialer
 * arrive with no setter. A lead that already has a setter, or that someone else holds, is left as it is.
 */
export function bookerPatch(
  lead: Pick<Lead, "setter" | "owner"> & ClaimFields,
  me: string,
  nowMs = Date.now(),
): Partial<Pick<Lead, "setter" | "owner">> {
  if (!me || lead.setter || leadHolder(lead, me, nowMs) !== null) return {};
  return lead.owner ? { setter: me } : { setter: me, owner: me };
}

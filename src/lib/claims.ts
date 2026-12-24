/**
 * Nurture claims (plan §4.2 "Claims"): a setter claims a lead for 48 hours
 * with the Nurture / Callback / WhatsApp button (or the pre-call disposition
 * of the same name). While the claim is live:
 * - the lead is only on the claimant's own Nurture list (and the setter views);
 * - other setters see "Claimed by <name> until <time>" and can't dial it;
 * - the claimant can't renew it (§8a.12).
 * The database applies the same rules (crm_guard_lead_claim, crm_guard_lock_length).
 */

import type { Lead } from "../types";
import { formatDay, formatTime, sameETDay } from "./format.js";

type ClaimFields = Pick<Lead, "nurtureClaimedBy" | "nurtureClaimedUntil">;

export interface LiveClaim {
  by: string;
  until: string;
}

/** The lead's claim while it is live, or null (no claim, ended, or unreadable). */
export function liveClaim(lead: ClaimFields, nowMs = Date.now()): LiveClaim | null {
  if (!lead.nurtureClaimedBy || !lead.nurtureClaimedUntil) return null;
  const untilMs = new Date(lead.nurtureClaimedUntil).getTime();
  if (!(untilMs > nowMs)) return null;
  return { by: lead.nurtureClaimedBy, until: lead.nurtureClaimedUntil };
}

/** "3:15 PM ET" today, "26 Dec 3:15 PM ET" on another day (claims last 48 hours). */
export function claimUntilText(until: string, now = new Date()): string {
  return sameETDay(until, now) ? formatTime(until) : `${formatDay(until)} ${formatTime(until)}`;
}

/** "Claimed by Jordan Price until 26 Dec 3:15 PM ET" ("by you" for the claimant). */
export function claimText(claim: LiveClaim, me: string, now = new Date()): string {
  const who = claim.by === me ? "you" : claim.by;
  return `Claimed by ${who} until ${claimUntilText(claim.until, now)}`;
}

/**
 * Why `me` can't claim this lead right now, or null when they can.
 * No renewal (§8a.12): the claimant can't claim again while their claim is live.
 */
export function claimRenewalRefusal(lead: ClaimFields, me: string, now = new Date()): string | null {
  const claim = liveClaim(lead, now.getTime());
  if (!claim || claim.by !== me) return null;
  return `You already claimed this lead until ${claimUntilText(claim.until, now)}. A claim can't be renewed while it's live.`;
}

/**
 * Why `me` may not dial this lead because someone else claimed it, or null.
 * An admin can dial it anyway (plan §8.13 default: admin override allowed).
 */
export function claimDialRefusal(lead: ClaimFields, me: string, isAdmin: boolean, now = new Date()): string | null {
  const claim = liveClaim(lead, now.getTime());
  if (!claim || claim.by === me || isAdmin) return null;
  return `${claimText(claim, me, now)}. Only they can call it until then.`;
}

export interface ClaimRow {
  leadId: string;
  leadName: string;
  by: string;
  /** When the claim was made (nurtureTaggedAt); null if unknown. */
  claimedAt: string | null;
  until: string;
  msLeft: number;
}

/** Every live claim, soonest to end first (the admin's All Claims view, [@7:51]). */
export function allClaims(
  leads: readonly (ClaimFields & Pick<Lead, "id" | "name" | "nurtureTaggedAt">)[],
  now = new Date(),
): ClaimRow[] {
  const nowMs = now.getTime();
  const rows: ClaimRow[] = [];
  for (const lead of leads) {
    const claim = liveClaim(lead, nowMs);
    if (!claim) continue;
    rows.push({
      leadId: lead.id,
      leadName: lead.name,
      by: claim.by,
      claimedAt: lead.nurtureTaggedAt ?? null,
      until: claim.until,
      msLeft: new Date(claim.until).getTime() - nowMs,
    });
  }
  return rows.sort((a, b) => a.msLeft - b.msLeft || a.leadName.localeCompare(b.leadName));
}

/** How many live claims each setter holds, most first. */
export function claimCounts(rows: readonly ClaimRow[]): { by: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.by, (counts.get(row.by) ?? 0) + 1);
  return [...counts]
    .map(([by, count]) => ({ by, count }))
    .sort((a, b) => b.count - a.count || a.by.localeCompare(b.by));
}

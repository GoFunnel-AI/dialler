/**
 * Lists that sit alongside the flow: 7FRT Lifetime (family `parallel`) and Nurture (family `claim`), plan §4.2.
 */
import type { Hit } from "./chain.js";
import type { Context } from "./context.js";

/**
 * 7FRT Lifetime: Campaign Name matches 7FRT, no live booking (an untriaged self-booking included), not won.
 * So it comes back after any outcome other than a live booking or a win (§8.11 default). A connect doesn't touch it.
 */
export function frt7(c: Context): Hit | null {
  return c.frt7 && c.liveBookings.length === 0 && !c.won ? { listId: "frt7", dueExitAt: null } : null;
}

/**
 * Nurture / Callback / WhatsApp: only the claimant, while the claim is live (48 h, no renewal §8a.12). Ways in:
 * the claim button and the pre-call Nurture disposition (§8.12 default: both). Not dialed (§8a.17).
 */
export function nurture(c: Context): Hit | null {
  const claim = c.facts.claim;
  return claim && c.claimActive ? { listId: "nurture", dueExitAt: claim.until, owner: claim.by } : null;
}

import { Lock } from "lucide-react";
import { claimText, liveClaim } from "../lib/claims";
import type { Lead } from "../types";
import { PILL_BASE, pillToneClass } from "./ui";

/** PILL_BASE, a size down, for list rows and search results. */
const COMPACT_PILL = "inline-flex items-center rounded-full px-1.5 py-[1px] text-[10px] font-semibold";

/**
 * "Claimed by <name> until <time>" on a lead someone claimed (plan §4.2
 * Claims). Same look as the lead page's lock pill. `othersOnly` hides it for
 * the claimant (lead rows and search: they already know).
 */
export function ClaimBadge({
  lead,
  me,
  othersOnly = false,
  compact = false,
}: {
  lead: Pick<Lead, "nurtureClaimedBy" | "nurtureClaimedUntil">;
  me: string;
  othersOnly?: boolean;
  compact?: boolean;
}) {
  const now = new Date();
  const claim = liveClaim(lead, now.getTime());
  if (!claim || (othersOnly && claim.by === me)) return null;
  const text = claimText(claim, me, now);
  return (
    <span
      className={`${compact ? COMPACT_PILL : PILL_BASE} ${pillToneClass("emerald")} inline-flex shrink-0 items-center gap-1`}
      title={claim.by === me ? `${text}. Only you can call it until then.` : `${text}. Only they can call it until then.`}
      data-testid="claim-badge"
    >
      <Lock size={compact ? 9 : 11} aria-hidden />
      {text}
    </span>
  );
}

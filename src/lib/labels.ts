import type { Lead, Opportunity, SourceLabel, BookingType, PillTone } from "../types";

/**
 * Resolve the owner-signed-off source label for a lead. See SOURCE_LABELS in
 * types.ts for the canonical list. Keeps the raw `source` + `channel` +
 * `funnelType` + `leadMagnet` fields as-is; this is display-only.
 */
export function sourceLabel(lead: Pick<Lead, "source" | "channel" | "funnelType" | "leadMagnet">): SourceLabel {
  if (lead.funnelType === "webinar") return "Webinar Opt-In";
  if (lead.funnelType === "resource" || lead.leadMagnet) return "Resource Opt-In";
  if (lead.funnelType === "dmSetter" || lead.source === "dmSetter") return "DM Setter Lead";
  if (lead.source === "linkedin" || lead.source === "twitter") return "LI/X Lead";
  if (lead.source === "youtube") return "Organic (YouTube)";
  if (lead.source === "instagram" && lead.channel === "organic") return "Organic (Instagram)";
  if (lead.source === "referral") return "Referral";
  return "FB Ads";
}

/** Pastel pill tone to use for a source label. Keeps the ticker/notification palette in sync. */
export function sourcePillTone(label: SourceLabel): PillTone {
  switch (label) {
    case "Organic (YouTube)":
      return "rose";
    case "Organic (Instagram)":
      return "violet";
    case "DM Setter Lead":
      return "emerald";
    case "LI/X Lead":
      return "sky";
    case "Webinar Opt-In":
      return "violet";
    case "Resource Opt-In":
      return "emerald";
    case "Referral":
      return "slateStrong";
    case "FB Ads":
      return "sky";
  }
}

/** Human-readable booking type from an opportunity, or "Direct" if nothing's set. */
export function bookingType(opp: Opportunity | undefined): BookingType {
  if (!opp) return "Direct";
  switch (opp.bookedVia) {
    case "direct":
    case "calendly":
      return "Direct";
    case "outbound":
      return "Outbound";
    case "dmSetter":
      return "DM Setter";
    case "setter":
    default:
      return "Triage";
  }
}

export function bookingPillTone(type: BookingType): PillTone {
  switch (type) {
    case "Direct":
      return "sky";
    case "Triage":
      return "amber";
    case "Outbound":
      return "violet";
    case "DM Setter":
      return "emerald";
  }
}

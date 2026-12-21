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

// -------------------------------------------------------------------------
// Dec 2026 (Raff): Source + Detail pair shown side-by-side in every smart
// list. `leadSource` is the top-level acquisition channel in clean Title
// Case (no abbreviations like "FB Ads" / "LI/X"), and `leadDetail` is the
// specific funnel / entry point / asset the lead came in on.
//
// The old `sourceLabel` and its abbreviated `shortSource` cousins are kept
// for notification titles and legacy consumers that still read them.
// -------------------------------------------------------------------------

export type LeadSource =
  | "Facebook Ads"
  | "Instagram Ads"
  | "Instagram Organic"
  | "YouTube Organic"
  | "YouTube Ads"
  | "Google Ads"
  | "Referral"
  | "Outbound DM"
  | "Cold Outbound"
  | "Inbound";

export type LeadDetail =
  | "Typeform"
  | "Typeform Drop-Off"
  | "Webinar Funnel"
  | "7 FRT Funnel"
  | "Offer Opt-In"
  | "Resource Opt-In"
  | "Direct Booking"
  | "VSL Funnel"
  | "Client Referral"
  | "DM Outreach";

/** Clean, Title-Case acquisition channel for the Source column. */
export function leadSource(
  lead: Pick<Lead, "source" | "channel" | "funnelType" | "isWebinar" | "sourceDetail">,
): LeadSource {
  const detail = (lead.sourceDetail ?? "").toLowerCase();

  // Explicit overrides from the sourceDetail field, when the setter / seed
  // tagged a precise channel we should honour verbatim.
  if (detail.includes("google ads")) return "Google Ads";
  if (detail === "cold outbound" || detail.includes("linkedin") || detail.includes("x organic")) {
    return "Cold Outbound";
  }
  if (detail === "dm setter" || detail.includes("dm outreach")) return "Outbound DM";
  // Someone not in the CRM who called or texted the dialer (api/webhooks/gofunnel.ts).
  if (detail === "called in" || detail === "texted in") return "Inbound";

  switch (lead.source) {
    case "facebook":
      return "Facebook Ads";
    case "instagram":
      return lead.channel === "paid" ? "Instagram Ads" : "Instagram Organic";
    case "youtube":
      return lead.channel === "paid" ? "YouTube Ads" : "YouTube Organic";
    case "organic":
      // Pure organic-search leads end up here in the seed; map to YouTube
      // Organic for the Title-Case family unless the detail steered us to
      // Google Ads above.
      return "YouTube Organic";
    case "referral":
      return "Referral";
    case "dmSetter":
      return "Outbound DM";
    case "linkedin":
    case "twitter":
      return "Cold Outbound";
  }
}

/**
 * Specific funnel / entry point / asset for the Detail column. Returns one
 * of the canonical `LeadDetail` labels OR the specific resource name the
 * lead opted into (e.g. `"7 Figure Roadmap"`, `"Licensing Blueprint"`).
 * Dec 2026 (Raff): widened to a string so the Detail pill in the Resource
 * Opt-Ins smart list reads the actual resource name instead of the generic
 * `"Resource Opt-In"` label — he removed the old "Resource Opted-In"
 * column because Detail already names the resource.
 */
export function leadDetail(
  lead: Pick<
    Lead,
    | "source"
    | "channel"
    | "funnelType"
    | "leadMagnet"
    | "isWebinar"
    | "sourceDetail"
    | "optInResource"
    | "id"
  >,
): string {
  // Explicit overrides from the sourceDetail field when it already names a
  // canonical detail label (lets the seed force an exact pair).
  const detail = lead.sourceDetail ?? "";
  const normalized = detail.trim();
  const canonical: LeadDetail[] = [
    "Typeform",
    "Typeform Drop-Off",
    "Webinar Funnel",
    "7 FRT Funnel",
    "Offer Opt-In",
    "Resource Opt-In",
    "Direct Booking",
    "VSL Funnel",
    "Client Referral",
    "DM Outreach",
  ];
  const match = canonical.find((c) => c.toLowerCase() === normalized.toLowerCase());
  if (match) return match;
  if (/^(called|texted) in$/i.test(normalized)) return normalized;

  // Derive from the lead's shape.
  if (lead.funnelType === "webinar" || lead.isWebinar) return "Webinar Funnel";
  if (lead.funnelType === "dmSetter" || lead.source === "dmSetter") return "DM Outreach";
  if (lead.source === "referral") return "Client Referral";
  if (lead.source === "linkedin" || lead.source === "twitter") return "DM Outreach";

  if (lead.leadMagnet) {
    // Prefer the specific resource name (e.g. "7 Figure Roadmap") over the
    // generic "Resource Opt-In" / "Offer Opt-In" labels so the Detail
    // column in the Resource Opt-Ins smart list reads cleanly.
    if (lead.optInResource) return lead.optInResource;
    if (lead.funnelType === "resource") return "Resource Opt-In";
    if (lead.funnelType === "offer") return "Offer Opt-In";
  }

  // Deterministic variation across Facebook / Instagram / YouTube so the
  // smart lists show a realistic mix of Raff's canonical details instead of
  // every lead collapsing to the same label.
  const hash = hashLeadId(lead.id);

  if (lead.source === "facebook") {
    // Paid Facebook leads: rotate across the 7 FRT funnel, Typeform,
    // Typeform Drop-Off and the long-form VSL funnel.
    if (lead.funnelType === "offer" && lead.leadMagnet) return "7 FRT Funnel";
    const rot = hash % 4;
    if (rot === 0) return "7 FRT Funnel";
    if (rot === 1) return "Typeform";
    if (rot === 2) return "Typeform Drop-Off";
    return "VSL Funnel";
  }
  if (lead.source === "youtube") {
    // YouTube organic: Typeform Drop-Off is the headline scenario Raff
    // called out, with occasional Offer Opt-In mixed in.
    return hash % 2 === 0 ? "Typeform Drop-Off" : "Offer Opt-In";
  }
  if (lead.source === "instagram") {
    if (lead.channel === "paid") return hash % 2 === 0 ? "Typeform" : "VSL Funnel";
    return hash % 2 === 0 ? "Offer Opt-In" : "Resource Opt-In";
  }
  if (lead.source === "organic") {
    return hash % 2 === 0 ? "Typeform Drop-Off" : "Offer Opt-In";
  }

  return "Typeform";
}

function hashLeadId(id: string | undefined): number {
  if (!id) return 0;
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/** Pastel pill tone for the Source column. */
export function leadSourcePillTone(source: LeadSource): PillTone {
  switch (source) {
    case "Facebook Ads":
      return "sky";
    case "Instagram Ads":
      return "violet";
    case "Instagram Organic":
      return "violet";
    case "YouTube Organic":
      return "rose";
    case "YouTube Ads":
      return "rose";
    case "Google Ads":
      return "amber";
    case "Referral":
      return "slateStrong";
    case "Outbound DM":
      return "emerald";
    case "Cold Outbound":
      return "slate";
    case "Inbound":
      return "amber";
  }
}

/** Pastel pill tone for the Detail column. Falls back to emerald for
 *  non-canonical labels (specific resource names like "7 Figure Roadmap"
 *  returned by `leadDetail()` for leadMagnet opt-in leads). */
export function leadDetailPillTone(detail: string): PillTone {
  switch (detail as LeadDetail) {
    case "Typeform":
      return "sky";
    case "Typeform Drop-Off":
      return "amber";
    case "Webinar Funnel":
      return "violet";
    case "7 FRT Funnel":
      return "gold";
    case "Offer Opt-In":
      return "emerald";
    case "Resource Opt-In":
      return "emerald";
    case "Direct Booking":
      return "sky";
    case "VSL Funnel":
      return "slate";
    case "Client Referral":
      return "slateStrong";
    case "DM Outreach":
      return "emerald";
    default:
      return "emerald";
  }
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

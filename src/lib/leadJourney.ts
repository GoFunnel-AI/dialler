/**
 * Lead Journey — derived from each lead + its opportunities and activities.
 *
 * Mirrors Raff's Close `[Buyer Journey] <Name>` auto-note built by
 * `buyer-journey-sync` (no AI) from Close, Hyros, Trakyo, and Slack. The
 * Lead Page's `Lead Journey` tab renders a formatted version of this
 * object; the raw-note accordion renders `rawNote` verbatim for parity
 * with the Close note.
 *
 * Attribution profiles are deterministic per lead (seeded by the lead id)
 * so every setter sees the same journey across reloads. One lead
 * (Marcus Hale) is pinned to the "untracked" edge case so the Watch Out
 * banner has a lead that always shows it.
 */

import type { CrmState, Lead, Opportunity } from "../types";
import { firstName } from "./format";
import { primaryOpp } from "./views";

export type JourneyTool = "Hyros" | "Trakyo" | "Close" | "Calendar" | "Slack" | "Whop";

export type PaymentStatus = "Not Paid Yet" | "Deposit" | "Paid";

export type AttributionProfile = "full" | "partial" | "untracked";

export interface JourneyEvent {
  at: string;
  tool: JourneyTool;
  title: string;
  identifier?: string;
  upcoming?: boolean;
}

/** Normalized attribution block for either Hyros (Click) or Trakyo (Touch). */
export interface ToolAttribution {
  tool: "Hyros" | "Trakyo";
  present: boolean;
  firstLabel: string;
  firstValue: string | null;
  firstAt?: string;
  lastLabel: string;
  lastValue: string | null;
  lastAt?: string;
  basedOnLabel: string;
  basedOnValue: string | null;
}

export interface LeadJourney {
  leadName: string;
  updatedAt: string;
  sources: Array<"Close" | "Hyros" | "Trakyo" | "Slack">;
  paymentStatus: PaymentStatus;
  firstTouchAt: string | null;
  lastTouchAt: string | null;
  cycleDays: number;
  worthKnowing: string[];
  events: JourneyEvent[];
  hyros: ToolAttribution;
  trakyo: ToolAttribution;
  watchOuts: string[];
  rawNote: string;
  profile: AttributionProfile;
}

/* ---------------------------------------------------------- seed helpers */

function hashCode(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) h = (h * 31 + input.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Which attribution shape a lead falls into. `Marcus Hale` is pinned to
 *  `untracked` because he's an unconfirmed Direct Booking — perfect host
 *  for the Max-style amber Watch Out banner. The rest derive from a stable
 *  hash of the lead id so every reload shows the same journey. */
function profileFor(lead: Lead): AttributionProfile {
  if (lead.name === "Marcus Hale") return "untracked";
  const h = hashCode(lead.id);
  // ~1 in 7 leads lands in `partial` (one tool has the click, the other
  // doesn't) — enough variety for Raff to see every state in the sample
  // data without overwhelming the typical "full" journey view.
  if (h % 7 === 0) return "partial";
  return "full";
}

/** Short Hyros-style campaign token derived from the lead's seed. */
function hyrosCampaign(lead: Lead): string {
  return lead.campaignName || "LNS | Warm | US | webinar | video";
}

/** Short Trakyo-style source token. */
function trakyoSource(lead: Lead): string {
  const channel = lead.sourceDetail?.toLowerCase() ?? lead.source;
  if (channel.includes("facebook") || channel.includes("meta")) return "fb / direct_vsl_opt_in";
  if (channel.includes("instagram")) return "ig_organic / bio_link";
  if (channel.includes("youtube")) return "yt / preroll_offer";
  if (channel.includes("google")) return "google / search_brand";
  if (channel.includes("referral")) return "referral / partner_intro";
  if (channel.includes("webinar")) return "webinar_opt_in / direct";
  return "organic / direct";
}

function msDay() {
  return 24 * 60 * 60 * 1000;
}

function addDays(baseIso: string, days: number): string {
  return new Date(new Date(baseIso).getTime() + days * msDay()).toISOString();
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.max(0, Math.round((new Date(toIso).getTime() - new Date(fromIso).getTime()) / msDay()));
}

/* ---------------------------------------------------------- opp helpers */

function nextDemoIso(lead: Lead, state: CrmState): string | null {
  const nowMs = Date.now();
  const opps = state.opportunities.filter((o) => o.leadId === lead.id && o.status === "Demo Booked");
  const future = opps
    .filter((o) => new Date(o.demoAt).getTime() > nowMs)
    .sort((a, b) => +new Date(a.demoAt) - +new Date(b.demoAt));
  if (future[0]) return future[0].demoAt;
  const any = opps.sort((a, b) => +new Date(b.demoAt) - +new Date(a.demoAt))[0];
  return any?.demoAt ?? null;
}

function closerForUpcomingCall(lead: Lead, opp: Opportunity | undefined): string {
  return opp?.contactId ? lead.closer || "Daniel Graham" : lead.closer || "Daniel Graham";
}

/* ---------------------------------------------------------- builder */

/** Build a `LeadJourney` from the lead + its opportunities/activities. */
export function buildLeadJourney(lead: Lead, state: CrmState): LeadJourney {
  const contact = state.contacts.find((c) => c.leadId === lead.id);
  const email = contact?.email || `${firstName(lead.name).toLowerCase()}@example.com`;
  const phone = contact?.phone;
  const profile = profileFor(lead);
  const opp = primaryOpp(lead.id, state.opportunities);
  const demoAt = nextDemoIso(lead, state);
  const nowMs = Date.now();
  const isFutureDemo = demoAt ? new Date(demoAt).getTime() > nowMs : false;

  const leadCreatedAt = lead.createdAt;
  // Derive earlier touchpoints relative to when the lead was created so a
  // young lead still has a believable click → opt-in → lead timeline.
  const adClickAt = addDays(leadCreatedAt, -4);
  const trakyoLandingAt = addDays(leadCreatedAt, -4 + 0.004);
  const vslOptInAt = addDays(leadCreatedAt, -1.5);

  const campaign = hyrosCampaign(lead);
  const adName = lead.adName || "ad01_brand_red_built_for_you";
  const trakyoSrc = trakyoSource(lead);

  const events: JourneyEvent[] = [];

  // The untracked profile skips every paid-ad / tool touch and leaves just
  // the Close lead creation + an upcoming calendar slot — same shape as
  // Raff's "Max" edge case.
  if (profile !== "untracked") {
    events.push({
      at: adClickAt,
      tool: "Hyros",
      title: `${lead.source === "facebook" ? "Facebook" : lead.source === "instagram" ? "Instagram" : "Paid"} Ad Click · ${campaign}`,
      identifier: email,
    });
    events.push({
      at: trakyoLandingAt,
      tool: "Trakyo",
      title: `Landing Page Visit · ${trakyoSrc}`,
      identifier: email,
    });
    events.push({
      at: vslOptInAt,
      tool: "Close",
      title: `${lead.isWebinar ? "Webinar Opt-In" : "VSL Opt-In"} · ${lead.optInResource || "7-Figure Offer Template"}`,
      identifier: email,
    });
  }

  events.push({
    at: leadCreatedAt,
    tool: "Close",
    title: "Close Lead Created",
    identifier: phone || email,
  });

  // Outbound setter touches derived from existing activity history.
  const outboundCalls = state.activities
    .filter((a) => a.leadId === lead.id && a.kind === "call" && a.direction === "outbound")
    .sort((a, b) => +new Date(a.at) - +new Date(b.at));
  const firstOutbound = outboundCalls[0];
  if (firstOutbound) {
    events.push({
      at: firstOutbound.at,
      tool: "Close",
      title: `Outbound Setter Call${firstOutbound.user ? ` · ${firstOutbound.user}` : ""}${firstOutbound.outcome === "answered" ? " (Pickup)" : " (No Pickup)"}`,
      identifier: phone || email,
    });
  }

  // Email / phone matched back to tools once the lead was created.
  if (profile === "full") {
    events.push({
      at: addDays(leadCreatedAt, 0.1),
      tool: "Hyros",
      title: "Email + Phone Matched to Ad Click",
      identifier: email,
    });
    events.push({
      at: addDays(leadCreatedAt, 0.12),
      tool: "Trakyo",
      title: "Email Matched to Landing Session",
      identifier: email,
    });
  } else if (profile === "partial") {
    events.push({
      at: addDays(leadCreatedAt, 0.12),
      tool: "Trakyo",
      title: "Email Matched to Landing Session",
      identifier: email,
    });
  }

  // Slack ping when the direct booking fired (only for direct-booked opps).
  if (opp?.bookedVia === "direct") {
    events.push({
      at: addDays(opp.setAt, 0.01),
      tool: "Slack",
      title: `#sales-alerts · New Direct Booking`,
      identifier: lead.name,
    });
  }

  // Upcoming closer call — anchored to the next booked demo, or an
  // artificial +3 day slot on Monday 12:00 ET for untracked leads so the
  // Worth Knowing callout still has something to render.
  const upcomingDemoAt = isFutureDemo
    ? demoAt!
    : profile === "untracked" && opp
      ? addDays(opp.demoAt, 3)
      : null;
  if (upcomingDemoAt) {
    events.push({
      at: upcomingDemoAt,
      tool: "Calendar",
      title: `Upcoming Closer Call · ${closerForUpcomingCall(lead, opp)}'s Calendar`,
      identifier: email,
      upcoming: true,
    });
  }

  events.sort((a, b) => +new Date(a.at) - +new Date(b.at));

  /* ---------- attribution tiles ---------- */

  const hyros: ToolAttribution = {
    tool: "Hyros",
    present: profile === "full",
    firstLabel: "First Click",
    firstValue: profile === "full" ? `${campaign} · ${adName}` : null,
    firstAt: profile === "full" ? adClickAt : undefined,
    lastLabel: "Last Click",
    lastValue: profile === "full" ? `${campaign} · ${adName}` : null,
    lastAt: profile === "full" ? trakyoLandingAt : undefined,
    basedOnLabel: "Based On",
    basedOnValue: profile === "full" ? "Email + Phone Match" : profile === "partial" ? "Lead Record · No tracked click" : "No tracked click",
  };

  const trakyoPresent = profile === "full" || profile === "partial";
  const trakyo: ToolAttribution = {
    tool: "Trakyo",
    present: trakyoPresent,
    firstLabel: "First Touch",
    firstValue: trakyoPresent ? trakyoSrc : null,
    firstAt: trakyoPresent ? trakyoLandingAt : undefined,
    lastLabel: "Last Touch",
    lastValue: trakyoPresent ? trakyoSrc : null,
    lastAt: trakyoPresent ? addDays(leadCreatedAt, 0.12) : undefined,
    basedOnLabel: "Status",
    basedOnValue: trakyoPresent ? "Email Matched" : "No Trakyo record",
  };

  /* ---------- watch outs ---------- */

  const watchOuts: string[] = [];
  if (!trakyo.present) {
    watchOuts.push("Trakyo has no record for any of this person's emails or phones.");
  }
  if (!hyros.present && profile === "untracked") {
    watchOuts.push("Hyros has a lead record but no tracked click.");
  }
  if (profile === "partial" && hyros.present === false) {
    watchOuts.push("Hyros has a lead record but no tracked click.");
  }

  /* ---------- cycle math ---------- */

  const touchTimes = events
    .filter((e) => !e.upcoming)
    .map((e) => new Date(e.at).getTime());
  const firstTouchAt = touchTimes.length ? new Date(Math.min(...touchTimes)).toISOString() : null;
  const lastTouchAt = touchTimes.length ? new Date(Math.max(...touchTimes)).toISOString() : null;

  // Untracked = Close record only = 0 days of activity.
  let cycleDays = 0;
  if (profile !== "untracked" && firstTouchAt && lastTouchAt) {
    cycleDays = daysBetween(firstTouchAt, lastTouchAt);
    if (cycleDays === 0 && firstTouchAt !== lastTouchAt) cycleDays = 1;
  }

  /* ---------- payment status ---------- */

  const paymentStatus: PaymentStatus =
    opp?.status === "Won"
      ? "Paid"
      : profile === "untracked"
        ? "Not Paid Yet"
        : opp?.bookedVia === "direct" && opp.confirmed
          ? "Deposit"
          : "Not Paid Yet";

  /* ---------- worth knowing ---------- */

  const worthKnowing: string[] = [];
  const upcomingEvent = events.find((e) => e.upcoming);
  if (upcomingEvent) {
    worthKnowing.push(
      `Open Call: ${upcomingEvent.title.replace(/^Upcoming Closer Call · /, "")} — ${fmtEtDateTime(upcomingEvent.at)}`,
    );
  }
  if (lead.nurtureClaimedUntil && new Date(lead.nurtureClaimedUntil).getTime() > nowMs) {
    worthKnowing.push(`Active 24-hr nurture lock to ${lead.nurtureClaimedBy ?? "setter"}.`);
  }
  if (opp?.bookedVia === "direct" && opp.confirmed === false) {
    worthKnowing.push(`Direct booking is unconfirmed — ping the lead before the call.`);
  }
  if (profile === "untracked") {
    worthKnowing.push(`Flag · Close lead created but no tracked touchpoints.`);
  }

  /* ---------- sources + raw note ---------- */

  const sources: LeadJourney["sources"] = ["Close"];
  if (hyros.present) sources.push("Hyros");
  if (trakyo.present) sources.push("Trakyo");
  if (opp?.bookedVia === "direct") sources.push("Slack");

  // Updated-at is the newest non-upcoming touch, or lead.createdAt when
  // the lead has none.
  const updatedAt = lastTouchAt ?? leadCreatedAt;

  const journey: LeadJourney = {
    leadName: lead.name,
    updatedAt,
    sources,
    paymentStatus,
    firstTouchAt,
    lastTouchAt,
    cycleDays,
    worthKnowing,
    events,
    hyros,
    trakyo,
    watchOuts,
    rawNote: "",
    profile,
  };
  journey.rawNote = renderRawNote(journey);
  return journey;
}

/* ---------------------------------------------------------- formatters */

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function fmtEtDate(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/New_York",
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(d);
}

function fmtEtDateTime(iso: string): string {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(d);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(d);
  return `${date}, ${time} ET`;
}

function fmtEtTimestamp(iso: string): string {
  return `${fmtEtDate(iso)} · ${new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso))} ET`;
}

/** Re-export for the Lead Journey tab UI. */
export const fmt = {
  date: fmtEtDate,
  dateTime: fmtEtDateTime,
  timestamp: fmtEtTimestamp,
  pad2,
};

/* ---------------------------------------------------------- raw note */

function renderRawNote(j: LeadJourney): string {
  const name = j.leadName;
  const upper = name.toUpperCase();
  const lines: string[] = [];
  lines.push(`[Buyer Journey] ${name}`);
  lines.push("");
  lines.push(`WHERE ${upper} CAME FROM`);
  for (const e of j.events) {
    const ts = fmtEtTimestamp(e.at);
    const tag = e.upcoming ? " [Upcoming]" : "";
    const who = e.identifier ? ` (${e.identifier})` : "";
    lines.push(`- ${e.tool} · ${ts}${tag} · ${e.title}${who}`);
  }
  lines.push("");
  lines.push("HOW EACH TOOL CREDITS THE SALE");
  if (j.hyros.present) {
    lines.push(`- Hyros · First Click · ${j.hyros.firstValue} · ${fmtEtTimestamp(j.hyros.firstAt!)}`);
    lines.push(`- Hyros · Last Click · ${j.hyros.lastValue} · ${fmtEtTimestamp(j.hyros.lastAt!)}`);
    lines.push(`- Hyros · Based On · ${j.hyros.basedOnValue}`);
  } else {
    lines.push(`- Hyros · No tracked click. Lead record present, click attribution missing.`);
  }
  if (j.trakyo.present) {
    lines.push(`- Trakyo · First Touch · ${j.trakyo.firstValue} · ${fmtEtTimestamp(j.trakyo.firstAt!)}`);
    lines.push(`- Trakyo · Last Touch · ${j.trakyo.lastValue} · ${fmtEtTimestamp(j.trakyo.lastAt!)}`);
    lines.push(`- Trakyo · Status · ${j.trakyo.basedOnValue}`);
  } else {
    lines.push(`- Trakyo · No Trakyo record for this person's emails or phones.`);
  }
  for (const w of j.watchOuts) lines.push(`- Watch out · ${w}`);
  lines.push("");
  lines.push("CONVERSION CYCLE");
  lines.push(`- Status · ${j.paymentStatus}`);
  if (j.firstTouchAt) lines.push(`- First Touch · ${fmtEtDate(j.firstTouchAt)}`);
  if (j.lastTouchAt) lines.push(`- Last Touch · ${fmtEtDate(j.lastTouchAt)}`);
  lines.push(`- Cycle Length · ${j.cycleDays} day${j.cycleDays === 1 ? "" : "s"} of activity`);
  lines.push("");
  lines.push("WORTH KNOWING");
  if (j.worthKnowing.length === 0) lines.push(`- Nothing flagged.`);
  for (const w of j.worthKnowing) lines.push(`- ${w}`);
  return lines.join("\n");
}

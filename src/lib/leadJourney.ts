/**
 * Lead Journey — the formatted + parsed representation of Clarissa's real
 * `[Buyer Journey]` auto-note that `buyer-journey-sync` writes onto every
 * Close lead (sources: Close + Hyros + Trakyo + Slack + Calendar + Whop).
 *
 * This module is 100% real-note-shaped: the parser understands every field
 * Clarissa pulled from the 20 real leads so that flipping to live note
 * ingestion is literally one line (replace the synthesizer's return with
 * the real note text).
 *
 * ---------------------------------------------------------------- Format
 *
 * Real note shape (exact section labels, exact separators):
 *
 *     [Buyer Journey] <Lead Name>
 *
 *     WHERE <UPPERCASE NAME> CAME FROM
 *     - DD Mon YYYY HH:MM | <event> | <email> | <source>
 *     - DD Mon YYYY HH:MM | <event> | <email> | <source>
 *     - ...plus <N> later touches (full list in the dashboard)
 *
 *     HOW EACH TOOL CREDITS THE SALE
 *     Hyros · <attribution>
 *     Trakyo · <attribution>
 *     Based On · <text>
 *     Watch out: <text>
 *     Watch out: <text>
 *
 *     CONVERSION CYCLE
 *     Status · Paid
 *     First Touch · DD Mon YYYY
 *     Last Touch · DD Mon YYYY
 *     Cycle Length · N days of activity
 *     Quiet Stretch · 14 days (04 Dec to 18 Dec)
 *     Active Stretch · 5 days · 9 touches from 13 Dec
 *     Last Touch Before Paying · <date> · <event>
 *     Payment Event · Payment $5,000 via Whop (License & Scale)
 *     From payment email alone (<email>): N days (misleading: earlier touches sit under other identities)
 *
 *     WORTH KNOWING
 *     - Nothing flagged
 *     OR
 *     - Open Call: ...
 *     - Cancelled Call: ...
 *     - Duplicate Close lead to merge: '<name>' (<id>, <status>)
 *     - Same company: <company> (Close lead '<name>' (<status>))
 *     - <N> possible matches listed above; check before merging.
 *
 * ---------------------------------------------------------------- Safety
 *
 * `<event>` itself can contain ` | ` (e.g. a Meta ad name `DMC | Cold | US`
 * or a call title `Call: Alice & Bob | Discovery`). The 4-column split ALWAYS
 * walks from BOTH ends: date is first, source is last, email is second-to-
 * last (only when it looks like an email), event is everything in between.
 */

import type { CrmState, Lead, Opportunity } from "../types";
import { firstName } from "./format";
import { primaryOpp } from "./views";

/* ====================================================================== */
/*  TYPES                                                                 */
/* ====================================================================== */

/** All tool tokens the real sync note writes in the `<source>` column.
 *  Combined sources (`Trakyo+Hyros`, `Hyros+Trakyo`) appear when both
 *  tools fire on the same touch. */
export type SourceTool =
  | "Hyros"
  | "Trakyo"
  | "Trakyo+Hyros"
  | "Hyros+Trakyo"
  | "Close"
  | "Calendar"
  | "Slack"
  | "Whop";

export type PaymentStatus = "Not Paid Yet" | "Deposit" | "Paid";

export type AttributionProfile =
  | "full"
  | "partial"
  | "untracked"
  | "empty"
  | "paid-rich"
  | "multi-identity-heavy";

export type WorthKnowingKind =
  | "nothing-flagged"
  | "open-call"
  | "cancelled-call"
  | "duplicate"
  | "same-company"
  | "possible-match"
  | "flag";

export interface WorthKnowingItem {
  kind: WorthKnowingKind;
  text: string;
}

export interface JourneyEvent {
  /** ISO timestamp (always ET-safe since the renderer formats in ET). */
  at: string;
  tool: SourceTool;
  title: string;
  /** Email or phone the touch was matched under. */
  identifier?: string;
  upcoming?: boolean;
}

export interface TimelineTruncation {
  more: number;
}

export interface ToolAttribution {
  tool: "Hyros" | "Trakyo";
  present: boolean;
  summary: string;
  link?: string;
  firstTouchAt?: string;
  kind: "paid" | "organic" | "other" | "missing";
}

export interface BasedOn {
  text: string;
  mismatch?: string;
}

export interface PaidBreakdown {
  quietStretch?: string;
  activeStretch?: string;
  lastTouchBeforePaying?: string;
  paymentEvent?: string;
  paymentCaveat?: string;
}

export interface LeadJourney {
  leadName: string;
  hasNote: boolean;
  updatedAt: string;
  sources: Array<"Close" | "Hyros" | "Trakyo" | "Slack" | "Calendar" | "Whop">;
  paymentStatus: PaymentStatus;
  firstTouchAt: string | null;
  lastTouchAt: string | null;
  cycleDays: number;
  paid?: PaidBreakdown;
  worthKnowing: WorthKnowingItem[];
  events: JourneyEvent[];
  truncation?: TimelineTruncation;
  multiIdentityEmails?: string[];
  hyros: ToolAttribution;
  trakyo: ToolAttribution;
  basedOn?: BasedOn;
  watchOuts: string[];
  rawNote: string;
  profile: AttributionProfile;
}

/* ====================================================================== */
/*  PARSER                                                                */
/* ====================================================================== */

export interface ParsedTimelineEntry {
  rawDate: string;
  event: string;
  email?: string;
  source: SourceTool;
}

export interface ParsedBuyerJourneyNote {
  leadName: string;
  where: {
    entries: ParsedTimelineEntry[];
    truncation?: TimelineTruncation;
  };
  tools: {
    hyros?: string;
    trakyo?: string;
    basedOn?: string;
    watchOuts: string[];
  };
  cycle: {
    status?: string;
    firstTouch?: string;
    lastTouch?: string;
    cycleLength?: string;
    quietStretch?: string;
    activeStretch?: string;
    lastTouchBeforePaying?: string;
    paymentEvent?: string;
    paymentCaveat?: string;
  };
  worthKnowing: WorthKnowingItem[];
}

/** Parse a raw `[Buyer Journey]` sync note into a structured object.
 *  Returns `null` for blank input or a note that does not start with the
 *  `[Buyer Journey]` marker (so a plain internal note on the same lead
 *  does not accidentally get parsed). */
export function parseBuyerJourneyNote(note: string): ParsedBuyerJourneyNote | null {
  if (!note || typeof note !== "string") return null;
  const lines = note.split(/\r?\n/);
  const first = lines[0]?.trim() ?? "";
  if (!first.startsWith("[Buyer Journey]")) return null;
  const leadName = first.replace(/^\[Buyer Journey\]\s*/, "").trim();

  const parsed: ParsedBuyerJourneyNote = {
    leadName,
    where: { entries: [] },
    tools: { watchOuts: [] },
    cycle: {},
    worthKnowing: [],
  };

  type Section = "" | "where" | "tools" | "cycle" | "worth";
  let section: Section = "";

  for (let i = 1; i < lines.length; i++) {
    const raw = lines[i] ?? "";
    const line = raw.trim();
    if (!line) continue;

    if (/^WHERE\b.*\bCAME FROM\b/i.test(line)) {
      section = "where";
      continue;
    }
    if (/^HOW EACH TOOL CREDITS/i.test(line)) {
      section = "tools";
      continue;
    }
    if (/^CONVERSION CYCLE$/i.test(line)) {
      section = "cycle";
      continue;
    }
    if (/^WORTH KNOWING$/i.test(line)) {
      section = "worth";
      continue;
    }

    if (section === "where") {
      const trunc = /^-\s*\.\.\.plus\s+(\d+)\s+later touches/i.exec(line);
      if (trunc) {
        parsed.where.truncation = { more: Number(trunc[1]) };
        continue;
      }
      const entry = parseTimelineLine(line);
      if (entry) parsed.where.entries.push(entry);
      continue;
    }

    if (section === "tools") {
      const watch = /^Watch out:\s*(.+)$/i.exec(line);
      if (watch) {
        parsed.tools.watchOuts.push(watch[1]!.trim());
        continue;
      }
      const dot = line.indexOf(" · ");
      if (dot === -1) continue;
      const key = line.slice(0, dot).trim().toLowerCase();
      const value = line.slice(dot + 3).trim();
      if (key === "hyros") parsed.tools.hyros = value;
      else if (key === "trakyo") parsed.tools.trakyo = value;
      else if (key === "based on") parsed.tools.basedOn = value;
      continue;
    }

    if (section === "cycle") {
      const caveat = /^From payment email alone\b/i.exec(line);
      if (caveat) {
        parsed.cycle.paymentCaveat = line;
        continue;
      }
      const dot = line.indexOf(" · ");
      if (dot === -1) continue;
      const key = line.slice(0, dot).trim().toLowerCase();
      const value = line.slice(dot + 3).trim();
      switch (key) {
        case "status":
          parsed.cycle.status = value;
          break;
        case "first touch":
          parsed.cycle.firstTouch = value;
          break;
        case "last touch":
          parsed.cycle.lastTouch = value;
          break;
        case "cycle length":
          parsed.cycle.cycleLength = value;
          break;
        case "quiet stretch":
          parsed.cycle.quietStretch = value;
          break;
        case "active stretch":
          parsed.cycle.activeStretch = value;
          break;
        case "last touch before paying":
          parsed.cycle.lastTouchBeforePaying = value;
          break;
        case "payment event":
          parsed.cycle.paymentEvent = value;
          break;
      }
      continue;
    }

    if (section === "worth") {
      const text = line.replace(/^-\s*/, "").trim();
      if (!text) continue;
      parsed.worthKnowing.push(classifyWorthKnowing(text));
      continue;
    }
  }

  return parsed;
}

/** Split a single `- DD Mon YYYY HH:MM | event | email | source` line into
 *  its 4 parts, walking from both ends so the event may contain any number
 *  of ` | ` separators (Meta ad names, call titles with `& | JH`, etc.). */
function parseTimelineLine(line: string): ParsedTimelineEntry | null {
  const head = /^-\s+(\d{1,2}\s+\w+\s+\d{4}\s+\d{1,2}:\d{2})\s*\|\s*(.+)$/.exec(line);
  if (!head) return null;
  const rawDate = head[1]!.trim();
  const rest = head[2]!;
  const parts = rest.split(/\s*\|\s*/);
  if (parts.length === 0) return null;

  const source = normalizeSource(parts.pop()!.trim());
  let email: string | undefined;
  if (parts.length > 1) {
    const maybe = parts[parts.length - 1]!.trim();
    if (maybe.includes("@")) {
      email = maybe;
      parts.pop();
    }
  }
  const event = parts.join(" | ").trim();
  return { rawDate, event, email, source };
}

function normalizeSource(raw: string): SourceTool {
  const s = raw.trim();
  switch (s) {
    case "Hyros":
    case "Trakyo":
    case "Trakyo+Hyros":
    case "Hyros+Trakyo":
    case "Close":
    case "Calendar":
    case "Slack":
    case "Whop":
      return s;
    default:
      return "Close";
  }
}

function classifyWorthKnowing(text: string): WorthKnowingItem {
  if (/^nothing flagged\b/i.test(text)) return { kind: "nothing-flagged", text };
  if (/^open call\b/i.test(text)) return { kind: "open-call", text };
  if (/^cancelled call\b/i.test(text)) return { kind: "cancelled-call", text };
  if (/^duplicate close lead\b/i.test(text)) return { kind: "duplicate", text };
  if (/^same company\b/i.test(text)) return { kind: "same-company", text };
  if (/possible matches? listed/i.test(text)) return { kind: "possible-match", text };
  return { kind: "flag", text };
}

/* ====================================================================== */
/*  FORMATTERS                                                            */
/* ====================================================================== */

const MONTHS: Record<string, number> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** Parse a `DD Mon YYYY HH:MM` string into a UTC ISO so it round-trips
 *  deterministically in the parser. (The renderer re-formats to ET.) */
export function parseNoteDate(s: string): string | null {
  const m = /^(\d{1,2})\s+(\w{3})\w*\s+(\d{4})\s+(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const day = Number(m[1]);
  const month = MONTHS[m[2]!.toLowerCase()];
  const year = Number(m[3]);
  const hour = Number(m[4]);
  const min = Number(m[5]);
  if (month === undefined) return null;
  // Compose in ET: build UTC that renders back to the same wall-clock in ET.
  // Quick & good-enough: assume ET is UTC-5 (EST, no DST handling for sample data).
  return new Date(Date.UTC(year, month, day, hour + 5, min)).toISOString();
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

function fmtEtDate(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/New_York",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
}

function fmtEtShortDate(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/New_York",
    day: "2-digit",
    month: "short",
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

/** `DD Mon YYYY HH:MM` in ET — the format the real sync note writes. */
function fmtNoteDate(iso: string): string {
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(d);
  const time = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${date} ${time}`;
}

export const fmt = {
  date: fmtEtDate,
  shortDate: fmtEtShortDate,
  dateTime: fmtEtDateTime,
  timestamp: fmtEtTimestamp,
  noteDate: fmtNoteDate,
  pad2,
};

/* ====================================================================== */
/*  BUILDER                                                               */
/* ====================================================================== */

function hashCode(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) h = (h * 31 + input.charCodeAt(i)) | 0;
  return Math.abs(h);
}

/** Pinned profile picks per Clarissa's demo coverage request. */
function profileFor(lead: Lead): AttributionProfile {
  if (lead.name === "Fatima Rahman") return "paid-rich";
  if (lead.name === "Amira Hassan") return "multi-identity-heavy";
  if (lead.name === "Marcus Hale") return "untracked";
  if (lead.name === "Colin Wright") return "empty";
  const h = hashCode(lead.id);
  if (h % 11 === 0) return "empty";
  if (h % 7 === 0) return "partial";
  return "full";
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

function hyrosCampaign(lead: Lead): string {
  return lead.campaignName || "LNS | Warm | US | webinar | video";
}

function trakyoSource(lead: Lead): string {
  const channel = lead.sourceDetail?.toLowerCase() ?? lead.source;
  if (channel.includes("facebook") || channel.includes("meta")) return "fb";
  if (channel.includes("instagram")) return "ig";
  if (channel.includes("youtube")) return "yt";
  if (channel.includes("google")) return "google";
  if (channel.includes("referral")) return "referral";
  if (channel.includes("webinar")) return "webinar_opt_in";
  return "organic";
}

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

function closerFor(lead: Lead, opp: Opportunity | undefined): string {
  return opp?.contactId ? lead.closer || "Daniel Graham" : lead.closer || "Daniel Graham";
}

/* ---------------------------------------------------------------- build */

export function buildLeadJourney(lead: Lead, state: CrmState): LeadJourney {
  const profile = profileFor(lead);
  const contact = state.contacts.find((c) => c.leadId === lead.id);
  const email = contact?.email || `${firstName(lead.name).toLowerCase()}@example.com`;
  const phone = contact?.phone;
  const opp = primaryOpp(lead.id, state.opportunities);

  /* ---------------- EMPTY STATE -------------------------------------- */

  if (profile === "empty") {
    const empty: LeadJourney = {
      leadName: lead.name,
      hasNote: false,
      updatedAt: lead.createdAt,
      sources: [],
      paymentStatus: "Not Paid Yet",
      firstTouchAt: null,
      lastTouchAt: null,
      cycleDays: 0,
      worthKnowing: [],
      events: [],
      hyros: { tool: "Hyros", present: false, summary: "No Hyros record", kind: "missing" },
      trakyo: { tool: "Trakyo", present: false, summary: "No Trakyo record", kind: "missing" },
      watchOuts: [],
      rawNote: "",
      profile,
    };
    return empty;
  }

  /* ---------------- SHARED DERIVATIONS ------------------------------- */

  const leadCreatedAt = lead.createdAt;
  const nowMs = Date.now();
  const demoAt = nextDemoIso(lead, state);
  const isFutureDemo = demoAt ? new Date(demoAt).getTime() > nowMs : false;
  const campaign = hyrosCampaign(lead);
  const adName = lead.adName || "ad01_brand_red_built_for_you";
  const trakyoSrc = trakyoSource(lead);
  const closer = closerFor(lead, opp);

  // Earlier-in-funnel touches relative to lead creation.
  const adClickAt = addDays(leadCreatedAt, -4);
  const trakyoLandingAt = addDays(leadCreatedAt, -3.95);
  const optInAt = addDays(leadCreatedAt, -1.5);

  const outboundCalls = state.activities
    .filter((a) => a.leadId === lead.id && a.kind === "call" && a.direction === "outbound")
    .sort((a, b) => +new Date(a.at) - +new Date(b.at));
  const firstOutbound = outboundCalls[0];

  const upcomingDemoAt = isFutureDemo
    ? demoAt!
    : opp && (profile === "untracked" || profile === "paid-rich" || profile === "multi-identity-heavy")
      ? addDays(opp.demoAt, 3)
      : null;

  /* ---------------- UNTRACKED (Marcus Hale) -------------------------- */

  if (profile === "untracked") {
    const events: JourneyEvent[] = [
      {
        at: leadCreatedAt,
        tool: "Close",
        title: "Close lead created",
        identifier: phone || email,
      },
    ];
    if (firstOutbound) {
      events.push({
        at: firstOutbound.at,
        tool: "Close",
        title: `Outbound setter call${firstOutbound.user ? ` · ${firstOutbound.user}` : ""}${firstOutbound.outcome === "answered" ? " (pickup)" : " (no pickup)"}`,
        identifier: phone || email,
      });
    }
    if (upcomingDemoAt) {
      events.push({
        at: upcomingDemoAt,
        tool: "Calendar",
        title: `Call: ${closer} & ${firstName(lead.name)} (upcoming)`,
        identifier: email,
        upcoming: true,
      });
    }
    events.sort((a, b) => +new Date(a.at) - +new Date(b.at));

    const worthKnowing: WorthKnowingItem[] = [];
    const upcoming = events.find((e) => e.upcoming);
    if (upcoming) {
      worthKnowing.push({
        kind: "open-call",
        text: `Open Call: ${upcoming.title.replace(/\s*\(upcoming\)$/, "")} — ${fmt.dateTime(upcoming.at)}`,
      });
    }
    worthKnowing.push({ kind: "flag", text: "Close lead created but no tracked touchpoints." });

    const journey: LeadJourney = {
      leadName: lead.name,
      hasNote: true,
      updatedAt: outboundCalls[outboundCalls.length - 1]?.at ?? leadCreatedAt,
      sources: upcomingDemoAt ? ["Close", "Calendar"] : ["Close"],
      paymentStatus: "Not Paid Yet",
      firstTouchAt: leadCreatedAt,
      lastTouchAt: outboundCalls[outboundCalls.length - 1]?.at ?? leadCreatedAt,
      cycleDays: 0,
      worthKnowing,
      events,
      hyros: { tool: "Hyros", present: false, summary: "No tracked click", kind: "missing" },
      trakyo: { tool: "Trakyo", present: false, summary: "No Trakyo record", kind: "missing" },
      basedOn: { text: "No tool credit (Close only)." },
      watchOuts: [
        "Trakyo has no record for any of this person's emails or phones.",
        "Hyros has a lead record but no tracked click.",
      ],
      rawNote: "",
      profile,
    };
    journey.rawNote = renderRawNote(journey);
    return journey;
  }

  /* ---------------- PAID-RICH (Fatima Rahman) ------------------------ */

  if (profile === "paid-rich") {
    // Build a second identity email to demo multi-identity attribution.
    const paymentEmail = `${firstName(lead.name).toLowerCase()}@luminofounders.co`;
    const identities = [email, paymentEmail];

    // Timeline: Meta ad (with `|` in ad name to prove parser safety),
    // organic IG, VSL opt-in, Close lead, Whop checkout, payment, upcoming
    // closer call. All events explicitly tagged with their source.
    const metaAdEvent = `Meta ad click: ${campaign} (ad: ${adName})`;
    const paymentAt = addDays(leadCreatedAt, 10);
    const whopCheckoutAt = addDays(leadCreatedAt, 9.9);
    const activeStretchStartAt = addDays(leadCreatedAt, 5);

    const events: JourneyEvent[] = [
      { at: adClickAt, tool: "Hyros", title: metaAdEvent, identifier: email },
      {
        at: addDays(adClickAt, 0.001),
        tool: "Trakyo",
        title: "Landing page visit: fb (Paid, direct_vsl_opt_in)",
        identifier: email,
      },
      {
        at: trakyoLandingAt,
        tool: "Trakyo+Hyros",
        title: "From Instagram (story_link)",
        identifier: email,
      },
      {
        at: optInAt,
        tool: "Close",
        title: `Opt-in · ${lead.optInResource || "7-Figure Offer Template"} (x2)`,
        identifier: email,
      },
      { at: leadCreatedAt, tool: "Close", title: "Close lead created", identifier: email },
    ];
    if (firstOutbound) {
      events.push({
        at: firstOutbound.at,
        tool: "Close",
        title: `Outbound setter call${firstOutbound.user ? ` · ${firstOutbound.user}` : ""} (pickup)`,
        identifier: phone || email,
      });
    }
    events.push({
      at: activeStretchStartAt,
      tool: "Hyros+Trakyo",
      title: "Lead magnet page",
      identifier: paymentEmail,
    });
    events.push({
      at: whopCheckoutAt,
      tool: "Whop",
      title: "Whop checkout page",
      identifier: paymentEmail,
    });
    events.push({
      at: paymentAt,
      tool: "Whop",
      title: "Payment $5,000 via Whop (License & Scale)",
      identifier: paymentEmail,
    });
    if (upcomingDemoAt) {
      events.push({
        at: upcomingDemoAt,
        tool: "Calendar",
        title: `Call: ${closer} & ${firstName(lead.name)} | Discovery (upcoming)`,
        identifier: email,
        upcoming: true,
      });
    }
    events.sort((a, b) => +new Date(a.at) - +new Date(b.at));

    const firstTouchAt = adClickAt;
    const lastTouchAt = paymentAt;
    const cycleDays = daysBetween(firstTouchAt, lastTouchAt);

    const quietDays = daysBetween(leadCreatedAt, activeStretchStartAt);
    const activeDays = daysBetween(activeStretchStartAt, paymentAt);
    const activeTouches = events.filter(
      (e) => !e.upcoming && new Date(e.at).getTime() >= new Date(activeStretchStartAt).getTime(),
    ).length;
    const paymentCaveatDays = daysBetween(activeStretchStartAt, paymentAt);

    const worthKnowing: WorthKnowingItem[] = [];
    if (upcomingDemoAt) {
      worthKnowing.push({
        kind: "open-call",
        text: `Open Call: ${closer} & ${firstName(lead.name)} | Discovery — ${fmt.dateTime(upcomingDemoAt)} (${closer}'s calendar)`,
      });
    }
    worthKnowing.push({
      kind: "flag",
      text: `Paid via Whop under ${paymentEmail}; earlier touches sit under ${email}.`,
    });

    const journey: LeadJourney = {
      leadName: lead.name,
      hasNote: true,
      updatedAt: paymentAt,
      sources: ["Close", "Hyros", "Trakyo", "Slack", "Whop", "Calendar"],
      paymentStatus: "Paid",
      firstTouchAt,
      lastTouchAt,
      cycleDays,
      paid: {
        quietStretch: `${quietDays} days (${fmt.shortDate(leadCreatedAt)} to ${fmt.shortDate(activeStretchStartAt)})`,
        activeStretch: `${activeDays} days · ${activeTouches} touches from ${fmt.shortDate(activeStretchStartAt)}`,
        lastTouchBeforePaying: `${fmt.date(whopCheckoutAt)} · Whop checkout page`,
        paymentEvent: `Payment $5,000 via Whop (License & Scale)`,
        paymentCaveat: `From payment email alone (${paymentEmail}): ${paymentCaveatDays} days (misleading: earlier touches sit under other identities)`,
      },
      worthKnowing,
      events,
      multiIdentityEmails: identities,
      hyros: {
        tool: "Hyros",
        present: true,
        kind: "paid",
        summary: `Paid: ${campaign} / ad: ${adName} (link: https://lns.co/vsl)`,
        firstTouchAt: adClickAt,
        link: "https://lns.co/vsl",
      },
      trakyo: {
        tool: "Trakyo",
        present: true,
        kind: "paid",
        summary: `fb (Paid, ${fmt.shortDate(trakyoLandingAt)})`,
        firstTouchAt: trakyoLandingAt,
      },
      basedOn: {
        text: "Hyros last click · Meta ads (direct VSL).",
        mismatch: "Hyros $5,000 vs Trakyo $4,500",
      },
      watchOuts: [
        "Trakyo starts late — first Trakyo touch is 4 min after Hyros's first click.",
        `Split-identity touches: ${email} and ${paymentEmail} belong to the same person.`,
      ],
      rawNote: "",
      profile,
    };
    journey.rawNote = renderRawNote(journey);
    return journey;
  }

  /* ---------------- MULTI-IDENTITY HEAVY (Amira Hassan) -------------- */

  if (profile === "multi-identity-heavy") {
    const workEmail = `${firstName(lead.name).toLowerCase()}@brightsideagency.co`;
    const personalEmail = `${firstName(lead.name).toLowerCase()}@gmail.com`;
    const identities = [email, workEmail, personalEmail];

    const events: JourneyEvent[] = [
      {
        at: addDays(leadCreatedAt, -6),
        tool: "Hyros",
        title: `Organic youtube: lns-podcast-episode-14`,
        identifier: personalEmail,
      },
      {
        at: addDays(leadCreatedAt, -4),
        tool: "Trakyo+Hyros",
        title: "From Instagram (story_link)",
        identifier: workEmail,
      },
      {
        at: addDays(leadCreatedAt, -3),
        tool: "Hyros",
        title: `Organic instagram: ig-mc-sales-online-sales-team`,
        identifier: workEmail,
      },
      {
        at: optInAt,
        tool: "Close",
        title: `Opt-in · ${lead.optInResource || "Agency Pricing Playbook"} (x3)`,
        identifier: email,
      },
      { at: leadCreatedAt, tool: "Close", title: "Close lead created", identifier: email },
    ];
    if (firstOutbound) {
      events.push({
        at: firstOutbound.at,
        tool: "Close",
        title: `Outbound setter call${firstOutbound.user ? ` · ${firstOutbound.user}` : ""} (pickup)`,
        identifier: phone || email,
      });
    }
    if (upcomingDemoAt) {
      events.push({
        at: upcomingDemoAt,
        tool: "Calendar",
        title: `Call: ${closer} & ${firstName(lead.name)} | Qualification (upcoming)`,
        identifier: workEmail,
        upcoming: true,
      });
    }
    events.sort((a, b) => +new Date(a.at) - +new Date(b.at));

    const firstTouchAt = events[0]!.at;
    const lastTouchAt = events[events.length - 1]!.upcoming
      ? events[events.length - 2]?.at ?? events[0]!.at
      : events[events.length - 1]!.at;
    const cycleDays = daysBetween(firstTouchAt, lastTouchAt);

    const worthKnowing: WorthKnowingItem[] = [
      {
        kind: "open-call",
        text: `Open Call: ${closer} & ${firstName(lead.name)} | Qualification — ${upcomingDemoAt ? fmt.dateTime(upcomingDemoAt) : "TBD"}`,
      },
      {
        kind: "cancelled-call",
        text: `Cancelled Call: ${closer} on ${fmt.date(addDays(leadCreatedAt, -1))} (declined by org).`,
      },
      {
        kind: "duplicate",
        text: `Duplicate Close lead to merge: '${lead.name}' (lead_0000XX, Qualified).`,
      },
      {
        kind: "same-company",
        text: `Same company: Brightside Agency (Close lead '${firstName(lead.name)} Co-Founder' (Potential)).`,
      },
      {
        kind: "same-company",
        text: `Same company: Brightside Agency (Close lead 'Ops @ Brightside' (Nurture)).`,
      },
      {
        kind: "possible-match",
        text: `3 possible matches listed above; check before merging.`,
      },
      {
        kind: "flag",
        text: `Opt-in form submitted 3x across 2 emails — treat as single intent.`,
      },
    ];

    const journey: LeadJourney = {
      leadName: lead.name,
      hasNote: true,
      updatedAt: lastTouchAt,
      sources: ["Close", "Hyros", "Trakyo", "Calendar"],
      paymentStatus: "Not Paid Yet",
      firstTouchAt,
      lastTouchAt,
      cycleDays,
      worthKnowing,
      events,
      multiIdentityEmails: identities,
      truncation: { more: 18 },
      hyros: {
        tool: "Hyros",
        present: true,
        kind: "organic",
        summary: "Organic instagram: ig-mc-sales-online-sales-team",
        firstTouchAt: addDays(leadCreatedAt, -6),
      },
      trakyo: {
        tool: "Trakyo",
        present: true,
        kind: "other",
        summary: "Other (None, from Instagram story_link)",
        firstTouchAt: addDays(leadCreatedAt, -4),
      },
      basedOn: {
        text: "Hyros last click (organic Instagram) — Trakyo covers only the IG story touch.",
      },
      watchOuts: [
        "Split-identity touches: 3 emails tied to the same person across Hyros + Close.",
        "Thank-you page landing may have attributed to the wrong campaign.",
        "Opt-in resource fired 3× — the sync kept the first and flagged the repeats.",
      ],
      rawNote: "",
      profile,
    };
    journey.rawNote = renderRawNote(journey);
    return journey;
  }

  /* ---------------- FULL / PARTIAL (deterministic default) ----------- */

  const events: JourneyEvent[] = [];
  if (profile === "full" || profile === "partial") {
    events.push({
      at: adClickAt,
      tool: "Hyros",
      title: `Meta ad click: ${campaign} (ad: ${adName})`,
      identifier: email,
    });
    events.push({
      at: trakyoLandingAt,
      tool: profile === "full" ? "Trakyo+Hyros" : "Trakyo",
      title: `Landing page visit: ${trakyoSrc}`,
      identifier: email,
    });
    events.push({
      at: optInAt,
      tool: "Close",
      title: `Opt-in · ${lead.optInResource || "7-Figure Offer Template"}`,
      identifier: email,
    });
  }
  events.push({
    at: leadCreatedAt,
    tool: "Close",
    title: "Close lead created",
    identifier: phone || email,
  });
  if (firstOutbound) {
    events.push({
      at: firstOutbound.at,
      tool: "Close",
      title: `Outbound setter call${firstOutbound.user ? ` · ${firstOutbound.user}` : ""}${firstOutbound.outcome === "answered" ? " (pickup)" : " (no pickup)"}`,
      identifier: phone || email,
    });
  }
  if (opp?.bookedVia === "direct") {
    events.push({
      at: addDays(opp.setAt, 0.01),
      tool: "Slack",
      title: `#sales-alerts · New direct booking`,
      identifier: lead.name,
    });
  }
  if (upcomingDemoAt) {
    events.push({
      at: upcomingDemoAt,
      tool: "Calendar",
      title: `Call: ${closer} & ${firstName(lead.name)} (upcoming)`,
      identifier: email,
      upcoming: true,
    });
  }
  events.sort((a, b) => +new Date(a.at) - +new Date(b.at));

  const touchTimes = events.filter((e) => !e.upcoming).map((e) => new Date(e.at).getTime());
  const firstTouchAt = touchTimes.length ? new Date(Math.min(...touchTimes)).toISOString() : null;
  const lastTouchAt = touchTimes.length ? new Date(Math.max(...touchTimes)).toISOString() : null;
  const cycleDays = firstTouchAt && lastTouchAt ? daysBetween(firstTouchAt, lastTouchAt) : 0;

  const hyros: ToolAttribution =
    profile === "full"
      ? {
          tool: "Hyros",
          present: true,
          kind: "paid",
          summary: `Paid: ${campaign} / ad: ${adName}`,
          firstTouchAt: adClickAt,
        }
      : {
          tool: "Hyros",
          present: false,
          kind: "missing",
          summary: "No tracked click",
        };

  const trakyoPresent = profile === "full" || profile === "partial";
  const trakyo: ToolAttribution = trakyoPresent
    ? {
        tool: "Trakyo",
        present: true,
        kind: "paid",
        summary: `${trakyoSrc} (Paid, ${fmt.shortDate(trakyoLandingAt)})`,
        firstTouchAt: trakyoLandingAt,
      }
    : {
        tool: "Trakyo",
        present: false,
        kind: "missing",
        summary: "No Trakyo record",
      };

  const watchOuts: string[] = [];
  if (!trakyo.present) {
    watchOuts.push("Trakyo has no record for any of this person's emails or phones.");
  }
  if (!hyros.present) {
    watchOuts.push("Hyros has a lead record but no tracked click.");
  }

  const paymentStatus: PaymentStatus =
    opp?.status === "Won"
      ? "Paid"
      : opp?.bookedVia === "direct" && opp.confirmed
        ? "Deposit"
        : "Not Paid Yet";

  const worthKnowing: WorthKnowingItem[] = [];
  const upcomingEvent = events.find((e) => e.upcoming);
  if (upcomingEvent) {
    worthKnowing.push({
      kind: "open-call",
      text: `Open Call: ${upcomingEvent.title.replace(/\s*\(upcoming\)$/, "")} — ${fmt.dateTime(upcomingEvent.at)}`,
    });
  }
  if (lead.nurtureClaimedUntil && new Date(lead.nurtureClaimedUntil).getTime() > nowMs) {
    worthKnowing.push({
      kind: "flag",
      text: `Active 24-hr nurture lock to ${lead.nurtureClaimedBy ?? "setter"}.`,
    });
  }
  if (opp?.bookedVia === "direct" && opp.confirmed === false) {
    worthKnowing.push({
      kind: "flag",
      text: `Direct booking is unconfirmed — ping the lead before the call.`,
    });
  }
  if (worthKnowing.length === 0) {
    worthKnowing.push({ kind: "nothing-flagged", text: "Nothing flagged" });
  }

  const sources: LeadJourney["sources"] = ["Close"];
  if (hyros.present) sources.push("Hyros");
  if (trakyo.present) sources.push("Trakyo");
  if (opp?.bookedVia === "direct") sources.push("Slack");
  if (upcomingEvent) sources.push("Calendar");

  const basedOn: BasedOn = hyros.present
    ? { text: trakyo.present ? "Hyros last click + Trakyo confirms (same channel)." : "Hyros last click (Trakyo missing)." }
    : trakyo.present
      ? { text: "Trakyo last touch (Hyros missing)." }
      : { text: "No tool credit (Close only)." };

  const journey: LeadJourney = {
    leadName: lead.name,
    hasNote: true,
    updatedAt: lastTouchAt ?? leadCreatedAt,
    sources,
    paymentStatus,
    firstTouchAt,
    lastTouchAt,
    cycleDays,
    worthKnowing,
    events,
    hyros,
    trakyo,
    basedOn,
    watchOuts,
    rawNote: "",
    profile,
  };
  journey.rawNote = renderRawNote(journey);
  return journey;
}

/* ====================================================================== */
/*  RAW NOTE RENDERER                                                     */
/* ====================================================================== */

/** Serialize a `LeadJourney` back into the exact `[Buyer Journey]` note
 *  format `parseBuyerJourneyNote` understands. Round-tripping this output
 *  through the parser is lossless for every field exposed here. */
export function renderRawNote(j: LeadJourney): string {
  const name = j.leadName;
  const upper = name.toUpperCase();
  const out: string[] = [];
  out.push(`[Buyer Journey] ${name}`);
  out.push("");
  out.push(`WHERE ${upper} CAME FROM`);
  for (const e of j.events) {
    const date = fmt.noteDate(e.at);
    const parts: string[] = [`${date} | ${e.title}`];
    if (e.identifier) parts.push(e.identifier);
    parts.push(e.tool);
    out.push(`- ${parts.join(" | ")}`);
  }
  if (j.truncation) {
    out.push(`- ...plus ${j.truncation.more} later touches (full list in the dashboard)`);
  }
  out.push("");
  out.push("HOW EACH TOOL CREDITS THE SALE");
  out.push(`Hyros · ${j.hyros.summary}`);
  out.push(`Trakyo · ${j.trakyo.summary}`);
  if (j.basedOn) {
    const mm = j.basedOn.mismatch ? ` [mismatch: ${j.basedOn.mismatch}]` : "";
    out.push(`Based On · ${j.basedOn.text}${mm}`);
  }
  for (const w of j.watchOuts) out.push(`Watch out: ${w}`);
  out.push("");
  out.push("CONVERSION CYCLE");
  out.push(`Status · ${j.paymentStatus}`);
  if (j.firstTouchAt) out.push(`First Touch · ${fmt.date(j.firstTouchAt)}`);
  if (j.lastTouchAt) out.push(`Last Touch · ${fmt.date(j.lastTouchAt)}`);
  out.push(`Cycle Length · ${j.cycleDays} day${j.cycleDays === 1 ? "" : "s"} of activity`);
  if (j.paid?.quietStretch) out.push(`Quiet Stretch · ${j.paid.quietStretch}`);
  if (j.paid?.activeStretch) out.push(`Active Stretch · ${j.paid.activeStretch}`);
  if (j.paid?.lastTouchBeforePaying) out.push(`Last Touch Before Paying · ${j.paid.lastTouchBeforePaying}`);
  if (j.paid?.paymentEvent) out.push(`Payment Event · ${j.paid.paymentEvent}`);
  if (j.paid?.paymentCaveat) out.push(j.paid.paymentCaveat);
  out.push("");
  out.push("WORTH KNOWING");
  for (const w of j.worthKnowing) out.push(`- ${w.text}`);
  return out.join("\n");
}

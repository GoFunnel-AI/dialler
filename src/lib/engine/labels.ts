/**
 * Paid or organic, "Opted into", the lead-magnet test and the 7FRT test (plan §4.1, §8a.18).
 */
import type { FunnelEntry, LeadFacts } from "./facts.js";

export type LabelSource = "source" | "campaign_name" | "default";

export interface Labels {
  paid: boolean;
  /** Which field decided paid/organic. */
  labelSource: LabelSource;
  /** The lead magnet shown on the dial card, or null. */
  optedInto: string | null;
}

/**
 * Close Source values the import already treats as empty (`sourceOf` in server/closePlan.ts). They count as a
 * blank Source here too, so the Campaign Name fallback applies to them.
 */
const PLACEHOLDER_SOURCES = new Set(["none", "unknown", "not provided", "utm-source"]);

export function isBlankSource(source: string | null | undefined): boolean {
  const v = (source ?? "").trim().toLowerCase();
  return v === "" || PLACEHOLDER_SOURCES.has(v);
}

const LEAD_MAGNET = /lead[\s_-]*magnet/i;
const LEAD_MAGNET_ENTRY = /^\s*lead-magnet:\s*/i;

/** Source says lead magnet. */
export function sourceSaysLeadMagnet(source: string | null | undefined): boolean {
  return !isBlankSource(source) && LEAD_MAGNET.test(source ?? "");
}

/** Funnels Entered has a `lead-magnet:` entry. */
export function hasLeadMagnetFunnel(entries: readonly FunnelEntry[]): boolean {
  return entries.some((e) => LEAD_MAGNET_ENTRY.test(e.name));
}

/** The `optin` path test: Source says lead magnet, or Funnels Entered has a `lead-magnet:` entry. Either is enough. */
export function isOptIn(facts: Pick<LeadFacts, "source" | "funnelsEntered">): boolean {
  return sourceSaysLeadMagnet(facts.source) || hasLeadMagnetFunnel(facts.funnelsEntered);
}

/**
 * Paid or organic (§8a.18, which supersedes the Source-only part of §8a.5 and resolves §8.3).
 * 1. Source first: "paid" / "bizop" → paid; "organic", email, lead magnet → organic; anything else non-blank → organic.
 * 2. Only when Source is blank: Campaign Name prefix `PAID //` (or containing "bizop") → paid,
 *    `ORGANIC //` / `LEAD MAGNET //` → organic.
 * 3. Otherwise organic.
 * Campaign Name is never read while Source has a value.
 */
export function paidOrOrganic(source: string | null | undefined, campaignName: string | null | undefined): Pick<Labels, "paid" | "labelSource"> {
  if (!isBlankSource(source)) {
    const s = (source ?? "").toLowerCase();
    if (/\bpaid\b|bizop/.test(s)) return { paid: true, labelSource: "source" };
    // "organic", email (§8.2: one example, [@16:55]), lead magnet, and every unclear value (§8.2 default) → organic.
    return { paid: false, labelSource: "source" };
  }
  const c = (campaignName ?? "").trim().toLowerCase();
  if (/^paid\s*\/\//.test(c) || c.includes("bizop")) return { paid: true, labelSource: "campaign_name" };
  if (/^organic\s*\/\//.test(c) || /^lead\s*magnet\s*\/\//.test(c)) return { paid: false, labelSource: "campaign_name" };
  return { paid: false, labelSource: "default" };
}

const clean = (v: string | null | undefined) => (v ?? "").trim();

/**
 * "Opted into" on the dial card ([@2:46], [@17:08]): the lead magnet from Funnels Entered (`lead-magnet:<name>`,
 * the latest one), else Current Funnel, else Campaign Name. Display only: it never decides a list.
 */
export function optedInto(facts: Pick<LeadFacts, "funnelsEntered" | "currentFunnel" | "campaignName">): string | null {
  const magnets = facts.funnelsEntered
    .map((e, i) => ({ e, i }))
    .filter(({ e }) => LEAD_MAGNET_ENTRY.test(e.name) && clean(e.name.replace(LEAD_MAGNET_ENTRY, "")))
    // Latest dated entry wins; undated entries keep their Close order, after the dated ones.
    .sort((a, b) => (a.e.at ?? -Infinity) - (b.e.at ?? -Infinity) || a.i - b.i);
  const last = magnets[magnets.length - 1];
  if (last) return clean(last.e.name.replace(LEAD_MAGNET_ENTRY, ""));
  const current = clean(facts.currentFunnel?.replace(LEAD_MAGNET_ENTRY, ""));
  if (current) return current;
  return clean(facts.campaignName) || null;
}

/** Campaign Name otherwise only identifies 7FRT (§4.1). */
const FRT7 = /7\s*-?\s*frt/i;
export function is7frt(campaignName: string | null | undefined): boolean {
  return FRT7.test(campaignName ?? "");
}

export function labelsOf(facts: LeadFacts): Labels {
  return { ...paidOrOrganic(facts.source, facts.campaignName), optedInto: optedInto(facts) };
}

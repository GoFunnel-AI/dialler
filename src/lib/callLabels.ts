/**
 * How the timeline names calls and texts that came from the dialer
 * (api/webhooks/gofunnel.ts). Pure, so the rules are tested in one place.
 */

import type { Activity } from "../types";

/** A call someone made to us that nobody picked up. */
export function isMissedInbound(a: Activity): boolean {
  return a.kind === "call" && a.direction === "inbound" && a.outcome !== "answered";
}

/** Our own call that didn't reach the person (no pickup or voicemail): the attempts rollup. */
export function isOurAttempt(a: Activity): boolean {
  return a.kind === "call" && a.direction !== "inbound" && (a.outcome === "attempted" || a.outcome === "voicemail");
}

/**
 * Dialer statuses that say nothing about how the call went (the rep hadn't
 * filed an outcome). Same list as UNFILED_CODES in server/dialerEvents.ts.
 */
const UNFILED_STATUS_CODES = new Set(["GFSKIP", "DISPO", "DONEM", "INCALL", "QUEUE", "NEW"]);

/** The outcome the rep picked in the dialer ("Callback", "Booked"), when there is one worth showing. */
export function dialerOutcomeLabel(a: Activity): string | null {
  const label = a.dialer?.outcomeLabel?.trim();
  if (!label) return null;
  if (a.dialer?.statusCode && UNFILED_STATUS_CODES.has(a.dialer.statusCode.toUpperCase())) return null;
  return label;
}

/** A text that really went through the dialer (sent from the CRM or seen by its webhook). */
export function isDialerText(a: Activity): boolean {
  return a.kind === "sms" && (a.dialer != null || a.id.startsWith("gf-text-"));
}

/** What the carrier said about a text we sent through the dialer. */
export function textDelivery(a: Activity): "Delivered" | "Failed" | "Sent" {
  if (a.dialer?.delivery === "delivered") return "Delivered";
  if (a.dialer?.delivery === "failed") return "Failed";
  return "Sent";
}

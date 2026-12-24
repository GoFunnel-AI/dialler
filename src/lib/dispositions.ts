import type { OppStatus } from "../types";

/**
 * Centralized Pre-Call and Post-Call dispositions.
 *
 * Single source of truth — every surface in the CRM that lets a rep tag a
 * lead or a booked call reads from this module: the Lead Page
 * `Disposition` dropdown, the DialerBar post-pickup buttons, the Today's
 * Sets / Unconfirmed / My Future Sets `Post-Call Disposition` column,
 * filters, and badges.
 *
 * Pre-Call dispositions are what SETTERS tag after a dial (before a booked
 * call lands): Bad Fit, Financially Disqualified, Funnelhack, Invalid
 * Number, DNC, plus the three yellow booking tags (Direct, Triage, Outbound).
 * Nurture / Callback / WhatsApp is the only amber Pre-Call entry and
 * claims the lead for 48 hours when it's picked.
 *
 * Post-Call dispositions are what CLOSERS tag after the booked call. The
 * six emerald `Call Showed // ...` entries + three orange booking outcomes.
 *
 * The 17 Dec walkthrough deliberately dropped these legacy items from the
 * Pre-Call set:
 *   - Confirmed Call / Confirmed Back (handled by the Confirmed checkbox)
 *   - Callback Required / Needs Nurture/Resources (replaced by
 *     Nurture / Callback / WhatsApp)
 *   - Not Interested, Wrong Number, Booked / Set (generic / vague)
 */

export type PreCallTone = "amber" | "slate" | "rose" | "yellow";
export type PostCallTone = "emerald" | "orange";

export interface PreCallDisposition {
  id: string;
  label: string;
  tone: PreCallTone;
  /** Keyboard shortcut used by the DialerBar wrap row (after Pickup). */
  shortcut?: string;
  /** Claims the lead for the current setter for 48 hours (plan §8.12: a second way into a claim, kept). */
  isNurture?: boolean;
  /** Counts as a set in the Power Dialer shift's own counter (the CRM counts a set once it is booked). */
  isSet?: boolean;
  /** Also toggles `lead.dnc` to true. */
  isDnc?: boolean;
}

export interface PostCallDisposition {
  id: string;
  label: string;
  tone: PostCallTone;
}

/**
 * Pre-Call Dispositions (Setters) — shown in the DialerBar AFTER Pickup
 * and in the Lead Page Disposition dropdown's top section. Keyboard
 * shortcuts 2–9 and 0 map to the buttons in the order below (1 is reserved
 * for "Next Lead"). The order is the Close walkthrough order, not alphabetical.
 */
export const PRE_CALL_DISPOSITIONS: readonly PreCallDisposition[] = [
  { id: "nurture-callback-whatsapp", label: "Nurture / Callback / WhatsApp", tone: "amber", shortcut: "2", isNurture: true },
  { id: "bad-fit",                   label: "Bad Fit",                        tone: "slate",  shortcut: "3" },
  { id: "fdq",                       label: "Financially Disqualified (FDQ)", tone: "slate",  shortcut: "4" },
  { id: "funnelhack",                label: "Funnelhack",                     tone: "slate",  shortcut: "5" },
  { id: "invalid-number",            label: "Invalid Number",                 tone: "slate",  shortcut: "6" },
  { id: "dnc",                       label: "DNC (Do Not Contact)",           tone: "rose",   shortcut: "7", isDnc: true },
  // Dec 2026 (Raff): Direct Booking (shortcut 8) was dropped from the
  // Pre-Call set. Triage Completed and Outbound Booked slide up to
  // shortcuts 8 and 9 so the DialerBar strip renumbers cleanly, no gap.
  { id: "triage-completed",          label: "Triage Completed",               tone: "yellow", shortcut: "8" },
  { id: "outbound-booked",           label: "Outbound Booked",                tone: "yellow", shortcut: "9", isSet: true },
];

/**
 * Post-Call Dispositions (Closers) — shown on booked-call rows in Today's
 * Sets / Unconfirmed / My Future Sets, and in the Lead Page dropdown's
 * second section. The six emerald `Call Showed // ...` outcomes come
 * first; the three orange cancellation/no-show outcomes follow.
 */
export const POST_CALL_DISPOSITIONS: readonly PostCallDisposition[] = [
  { id: "showed-fu",            label: "Call Showed // FU",           tone: "emerald" },
  { id: "showed-no-fu",         label: "Call Showed // No FU",        tone: "emerald" },
  { id: "showed-lost",          label: "Call Showed // Lost",         tone: "emerald" },
  { id: "showed-disqualified",  label: "Call Showed // Disqualified", tone: "emerald" },
  { id: "showed-closed",        label: "Call Showed // Closed",       tone: "emerald" },
  { id: "showed-deposit",       label: "Call Showed // Deposit",      tone: "emerald" },
  { id: "no-show",              label: "No Showed Booking",           tone: "orange" },
  { id: "cancelled",            label: "Cancelled Booking",           tone: "orange" },
  { id: "rescheduling",         label: "Rescheduling Booking",        tone: "orange" },
];

/**
 * What each post-call outcome does to the set itself, so the calendar, My Future Sets,
 * the show rate and the dialer's stop list follow it. Showed-but-not-closed outcomes
 * count as a held call (Demo Completed); Closed and Deposit count as Won.
 */
const POST_CALL_SET_STATUS: Record<string, OppStatus> = {
  "showed-fu": "Demo Completed",
  "showed-no-fu": "Demo Completed",
  "showed-lost": "Demo Completed",
  "showed-disqualified": "Demo Completed",
  "showed-closed": "Won",
  "showed-deposit": "Won",
  "no-show": "No Show",
  cancelled: "Cancelled",
  rescheduling: "Rescheduled",
};

/** The set status a post-call outcome means, or null for an unknown id. */
export function setStatusForOutcome(dispositionId: string | null | undefined): OppStatus | null {
  return (dispositionId && POST_CALL_SET_STATUS[dispositionId]) || null;
}

/**
 * The set's status after its outcome is cleared: back to Demo Booked when the outcome
 * set it, otherwise unchanged (someone changed it another way since).
 */
export function setStatusAfterClear(current: OppStatus, clearedId: string | null | undefined): OppStatus {
  return setStatusForOutcome(clearedId) === current ? "Demo Booked" : current;
}

/** Look up a Pre-Call disposition by id. */
export function findPreCallDisposition(id: string | undefined | null): PreCallDisposition | undefined {
  if (!id) return undefined;
  return PRE_CALL_DISPOSITIONS.find((d) => d.id === id);
}

/** Look up a Post-Call disposition by id. */
export function findPostCallDisposition(id: string | undefined | null): PostCallDisposition | undefined {
  if (!id) return undefined;
  return POST_CALL_DISPOSITIONS.find((d) => d.id === id);
}

/** Resolve either kind by id — handy when the surface doesn't care which. */
export function findAnyDisposition(id: string | undefined | null): PreCallDisposition | PostCallDisposition | undefined {
  return findPreCallDisposition(id) ?? findPostCallDisposition(id);
}

/** Readable label for a disposition id, or "—" when unset. */
export function dispositionLabel(id: string | undefined | null): string {
  return findAnyDisposition(id)?.label ?? "—";
}

/** Dot colour class for a Pre-Call tone — matches the Close screenshot. */
export function preCallDotClass(tone: PreCallTone): string {
  switch (tone) {
    case "amber":  return "bg-amber-400";
    case "slate":  return "bg-sky-400";    // "blue dot" in the Close screenshot
    case "rose":   return "bg-rose-400";
    case "yellow": return "bg-yellow-300";
  }
}

/** Dot colour class for a Post-Call tone. */
export function postCallDotClass(tone: PostCallTone): string {
  switch (tone) {
    case "emerald": return "bg-emerald-400";
    case "orange":  return "bg-orange-400";
  }
}

/** Compact pill class for a Pre-Call tone (used in DialerBar wrap row). */
export function preCallPillClass(tone: PreCallTone): string {
  switch (tone) {
    case "amber":  return "border-amber-400/40 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20";
    case "slate":  return "border-sky-400/30 bg-sky-500/10 text-sky-100 hover:bg-sky-500/20";
    case "rose":   return "border-rose-400/40 bg-rose-500/10 text-rose-100 hover:bg-rose-500/20";
    case "yellow": return "border-yellow-300/50 bg-yellow-400/15 text-yellow-100 hover:bg-yellow-400/25";
  }
}

/** Compact pill class for a Post-Call tone (used in the Sets table + feed). */
export function postCallPillClass(tone: PostCallTone): string {
  switch (tone) {
    case "emerald": return "border-emerald-400/40 bg-emerald-500/15 text-emerald-100 hover:bg-emerald-500/25";
    case "orange":  return "border-orange-400/40 bg-orange-500/15 text-orange-100 hover:bg-orange-500/25";
  }
}

/** Light-mode `<select>` text class for the Sets table Post-Call column. */
export function postCallSelectTextClass(tone: PostCallTone): string {
  switch (tone) {
    case "emerald": return "border-emerald-400 bg-emerald-50 text-emerald-800";
    case "orange":  return "border-orange-400 bg-orange-50 text-orange-800";
  }
}

// --- Legacy LeadList Post-Call Disposition `<select>` compatibility ------
//
// The Sets table originally used a tiny `const DISPOSITIONS = [...]` from
// this module. Keep a `DEFAULT_DISPOSITION` sentinel for the "not yet
// dispositioned" state; the new typed API is used everywhere else.
export const DEFAULT_POST_CALL_DISPOSITION_ID = "" as const;

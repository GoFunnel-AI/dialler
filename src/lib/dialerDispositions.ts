/**
 * Dialer post-call dispositions. Shared between the DialerBar (which sits on
 * the lead page during an active session) and anything else that needs to
 * know the pickup / set flags for a disposition.
 *
 * Distinct from `dispositions.ts`, which is the Today's Sets post-call
 * dropdown.
 */

import type { Activity } from "../types";

export type Disposition =
  | "no-answer"
  | "voicemail"
  | "booked"
  | "callback"
  | "not-interested"
  | "wrong-number"
  | "dnc";

export interface DispositionConfig {
  id: Disposition;
  label: string;
  outcome: Activity["outcome"];
  /** True if this disposition means a human picked up the call. */
  isPickup: boolean;
  /** True if this disposition books a demo. */
  isSet: boolean;
  shortcut: string;
  tone: "neutral" | "good" | "warn" | "bad";
}

// 17 Dec push: the stand-alone Voicemail disposition was removed per Raff's
// walkthrough — voicemails fold into No Answer / No Pickup, and the ringing
// row no longer offers a Voicemail button either.
export const DIALER_DISPOSITIONS: DispositionConfig[] = [
  { id: "no-answer", label: "No Answer", outcome: "attempted", isPickup: false, isSet: false, shortcut: "1", tone: "neutral" },
  { id: "booked", label: "Booked / Set", outcome: "answered", isPickup: true, isSet: true, shortcut: "2", tone: "good" },
  { id: "callback", label: "Callback", outcome: "answered", isPickup: true, isSet: false, shortcut: "3", tone: "warn" },
  { id: "not-interested", label: "Not Interested", outcome: "answered", isPickup: true, isSet: false, shortcut: "4", tone: "bad" },
  { id: "wrong-number", label: "Wrong Number", outcome: "answered", isPickup: true, isSet: false, shortcut: "5", tone: "bad" },
  { id: "dnc", label: "DNC", outcome: "answered", isPickup: true, isSet: false, shortcut: "6", tone: "bad" },
];

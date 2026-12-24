/**
 * What the engine knows about one lead: plain data the server builds from the `crm_*` rows (and, at go-live,
 * from the read-only Close backfill, see bootstrap.ts). Every time is epoch milliseconds. Nothing here reads a
 * database or the network: the rules only ever see this shape.
 */

/** A set (booked call). `status` uses the CRM's set statuses (`OPP_STATUSES` in src/types.ts). */
export interface SetFact {
  id: string;
  status: "Demo Booked" | "Demo Completed" | "No Show" | "Cancelled" | "Rescheduled" | "Won" | "Lost";
  /**
   * How it was booked, as saved on the set. `calendly` (Calendly sync) and `direct` (Book Them In) are
   * self-bookings. Anything else, including none at all (a booking that exists only in Close), counts as a
   * setter booking (§8.8 default).
   */
  bookedVia?: string | null;
  /** When it was booked. For a self-booking this is the arrival time A (§8.5 default). */
  setAt: number;
  /** When the call is. */
  demoAt: number;
  /** The "Triage Completed" disposition was set on it (src/lib/dispositions.ts). `bookedVia: "setter"` also means triaged. */
  triaged?: boolean;
  /** The booking calendar, when known. Used to spot webinar self-bookers once that calendar is identified (§8.14). */
  calendar?: string | null;
}

/** One Funnels Entered value, with the date it was entered when Close gives one. */
export interface FunnelEntry {
  name: string;
  at: number | null;
}

/** A setter's claim (the claim button, or the pre-call Nurture disposition, §8.12 default: both). */
export interface ClaimFact {
  by: string;
  at: number;
  until: number;
}

export interface LeadFacts {
  leadId: string;
  /** The first arrival: Close `date_created`. */
  createdAt: number;
  /** Dated returns: a Close `lead.created` that matched this CRM lead (`closePlan.sameLead`). */
  returns: number[];
  /** Funnels Entered. An entry dated more than 30 minutes after the previous arrival is also a return (§4.4). */
  funnelsEntered: FunnelEntry[];
  /** Close "Current Funnel". */
  currentFunnel: string | null;
  /** Close "Source", raw. */
  source: string | null;
  /** Close "Campaign Name", raw. */
  campaignName: string | null;
  /**
   * J: when the lead joined the webinar list (Webinar Evergreen Pipeline became Registered or VIP Registered).
   * Null when it never registered. The latest registration when there are several.
   */
  webinarJoinedAt: number | null;
  sets: SetFact[];
  /** Answered calls (a campaign's or click-to-call), each the time it was answered. */
  connections: number[];
  claim: ClaimFact | null;
  dnc: boolean;
  /** Lead status / Close status label. Bad Fit, Not Interested and Unqualified take the lead off every list. */
  exitStatus: string | null;
  /** The CRM lead has no Close lead left (merged or deleted away). */
  gone: boolean;
  /** When the deal was won. */
  wonAt: number | null;
  /** 10-digit US/Canada phone, or null. The engine still decides membership; the sender marks it `not_in_dialer`. */
  phone10: string | null;
}

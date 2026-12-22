/**
 * The smart lists that can feed the auto-dialer, used by the browser (which
 * lists show "Send to dialer") and the server (server/listSyncPlan.ts).
 *
 * Left out: lists that depend on who is looking (My …), lists of booked or won
 * leads (the auto-dialer never calls those), the 3-minute urgent list, and
 * Time Zone Relevant (the dialer keeps to each lead's own calling hours).
 */
export const DIALER_VIEWS: Readonly<Record<string, string>> = {
  leads: "All callable leads",
  "speed-to-lead-all": "Speed To Lead (<24 Hr)",
  "opt-in-leads": "Resource Opt-Ins",
  "shared-nurture": "Shared Nurture",
  "organic-under-7": "Organic Leads (<7 Days)",
  "paid-under-7": "Paid Leads (<7 Days)",
  "organic-paid-7-30": "Organic / Paid (7–30 Days)",
  "ns-ca-rs": "NS / CA / RS",
  "seven-frt-lifetime": "7FRT Lifetime",
  "positive-em-txt": "Positive EM/TXT",
  "webinar-nb": "Webinar [Show/NB]",
  "webinar-optin-ns": "Webinar [Opt-In/NS]",
};

/** The id "Send to dialer" uses for a list on screen, or null when it can't feed the dialer. */
export function dialerViewId(listKey: string): string | null {
  const id = listKey.startsWith("view:") ? listKey.slice(5) : listKey;
  return Object.hasOwn(DIALER_VIEWS, id) ? id : null;
}

/** GET/POST /api/push/lists (api/push/lists.ts). */
export interface DialerListLink {
  viewId: string;
  name: string;
  campaignId: string;
  campaignName: string;
  active: boolean;
  createdBy: string;
  /** People on the dialer list now, and people the dialer held back. */
  sent: number;
  held: number;
  lastRun: { at: string; left: number; error: string | null } | null;
}

export interface DialerListPreview {
  /** People who would be (or are) on the dialer list. */
  callable: number;
  /** Leads on the smart list that stay off the dialer, by why. */
  kept: { dnc: number; bookedOrBadFit: number; noUsPhone: number; samePhone: number; onOtherList: number };
}

export interface DialerListsAnswer {
  canChange: boolean;
  /** False: the server switch CRM_DIALER_SENDS is off, nothing can be sent. */
  sendsOn: boolean;
  links: DialerListLink[];
  preview?: DialerListPreview;
  /** This list is on its campaign in the dialer; false = someone still has to add it there. Null: not known. */
  onCampaign?: boolean | null;
}

/**
 * Every time boundary the list engine uses, in milliseconds of elapsed time (plan §4.2: "All times are
 * elapsed time"). A is the latest arrival, J is when the lead joined the webinar list.
 */

export const MINUTE_MS = 60_000;
export const HOUR_MS = 60 * MINUTE_MS;
export const DAY_MS = 24 * HOUR_MS;

/** Urgent Dials: from A until A+3m ([@6:49], §8a.1). */
export const URGENT_WINDOW_MS = 3 * MINUTE_MS;
/** Speed To Lead: from A+3m until A+24h. Also the end of the "first 24 hours" for every path. */
export const SPEED_TO_LEAD_END_MS = 24 * HOUR_MS;
/** Resource Opt-Ins and Organic/Paid <7 end at A+8d ("day 8"), when 7–30 starts. */
export const FIRST_WEEK_END_MS = 8 * DAY_MS;
/** Organic/Paid 7–30 end at A+30d; after that the lead is on no chain list. */
export const CHAIN_END_MS = 30 * DAY_MS;

/** Webinar lists (Opt-In/NS, Webinar Direct) run from J until J+7d ([@14:34], [@14:53]). */
export const WEBINAR_LIST_END_MS = 7 * DAY_MS;
/** Webinar path: Organic/Paid <7 from J+7d until J+14d. */
export const WEBINAR_UNDER7_END_MS = 14 * DAY_MS;
/** Webinar path: Organic/Paid 7–30 from J+14d until J+30d. */
export const WEBINAR_CHAIN_END_MS = 30 * DAY_MS;

/** Show No Close 14+: from the call (demo_at) + 14 days ([@24:53]–[@24:57]). */
export const SHOW_NO_CLOSE_DELAY_MS = 14 * DAY_MS;
/** RGA Signed Clients: from the win + 14 days ([@27:03]–[@27:15]). */
export const RGA_DELAY_MS = 14 * DAY_MS;

/** A Funnels Entered entry dated more than this after the previous arrival is a return (§4.4). */
export const RETURN_GAP_MS = 30 * MINUTE_MS;

/** A claim holds the lead for 48 hours (§4.2 Nurture). The server sets `claim.until`; this is its length. */
export const CLAIM_HOLD_MS = 48 * HOUR_MS;

/** Bootstrap pulls Close call history only for leads whose latest arrival is this recent (§4.5). */
export const CLOSE_CALL_HISTORY_WINDOW_MS = 30 * DAY_MS;

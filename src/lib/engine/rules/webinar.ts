/**
 * Webinar lists (family `webinar`, group `webinar`), plan §4.2. Only for paths `webinar` and `webinar_direct`,
 * and only while the lead is in the flow (so no connection at or after A).
 */
import { WEBINAR_LIST_END_MS } from "../constants.js";
import type { Hit } from "./chain.js";
import type { Context } from "./context.js";

const inWindow = (c: Context) => c.J !== null && c.J <= c.now && c.now < c.J + WEBINAR_LIST_END_MS;

/**
 * Webinar Direct: path `webinar_direct`, untriaged, call still ahead, `J ≤ now < J+7d` ([@14:34], [@14:53]).
 * Leaves at whichever comes first: J+7d, triage (§8.6 default, extended from Direct Bookings [@5:27]), the call
 * time passing (§8a.10), a booking change, or a connect.
 *
 * At J+7d a lead still untriaged with the call ahead goes on NO list until its call outcome. It does not move to
 * Direct Bookings. Owner decision §8a.19 (option b of §8.7), per Raff at [@12:28], 2026-12-24.
 */
export function webinarDirect(c: Context): Hit | null {
  const set = c.untriagedFutureDirect;
  if (c.path !== "webinar_direct" || !set || !inWindow(c)) return null;
  return { listId: "web_direct", dueExitAt: Math.min((c.J as number) + WEBINAR_LIST_END_MS, set.demoAt) };
}

/** Webinar Opt-In/NS: path `webinar`, `J ≤ now < J+7d`. Attendees can't be taken out yet (§8.15, Phase 2). */
export function webinarOptIn(c: Context): Hit | null {
  if (c.path !== "webinar" || !inWindow(c)) return null;
  return { listId: "web_optin", dueExitAt: (c.J as number) + WEBINAR_LIST_END_MS };
}

/** Webinar Direct first, then Webinar Opt-In/NS. */
export function webinarList(c: Context): Hit | null {
  if (!c.inFlow) return null;
  return webinarDirect(c) ?? webinarOptIn(c);
}

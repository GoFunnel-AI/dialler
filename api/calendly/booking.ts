/**
 * Book Them In through Calendly (server/calendly.ts).
 *
 * GET  ?from=<ms>&to=<ms>&closer=<name> — the open times to show. While
 *      booking is switched off this answers `{ on: false }`; an admin can add
 *      `&preview=1` to see the times anyway (booking still refuses).
 * POST — books one call.
 */

import { requireUser } from "../../server/auth.js";
import { bookCall, bookingTimes, calendlyBookingOn, type BookingRequest } from "../../server/calendly.js";
import { HttpError, handle, json, readJson } from "../../server/http.js";

export const GET = handle(async (request) => {
  const user = await requireUser(request);
  const query = new URL(request.url).searchParams;
  const on = calendlyBookingOn();
  if (!on && !(user.role === "admin" && query.get("preview") === "1")) return json({ on: false });
  const from = Number(query.get("from"));
  const to = Number(query.get("to"));
  if (!(from > 0) || !(to > from) || to - from > 8 * 24 * 3600_000) {
    throw new HttpError(400, "invalid_request", "Ask for one week at a time.");
  }
  return json({ on, preview: !on, ...(await bookingTimes(query.get("closer") ?? "", from, to)) });
});

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  return json(await bookCall(user, await readJson<BookingRequest>(request)));
});

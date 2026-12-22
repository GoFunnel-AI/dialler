/**
 * GET /api/calendar/google?from=<ms>&to=<ms> — the calls typed straight into
 * the closers' Google Calendars, for the CRM's calendar (server/googleCalls.ts).
 * Any signed-in team member. `{ on: false }` until the calendars are connected.
 */

import { requireUser } from "../../server/auth.js";
import { googleCalls } from "../../server/googleCalls.js";
import { HttpError, handle, json } from "../../server/http.js";

const MAX_RANGE_MS = 15 * 24 * 3600_000;

export const GET = handle(async (request) => {
  await requireUser(request);
  const query = new URL(request.url).searchParams;
  const from = Number(query.get("from"));
  const to = Number(query.get("to"));
  if (!(from > 0 && to > from && to - from <= MAX_RANGE_MS) || to > 8e15) {
    throw new HttpError(400, "invalid_request", "Pick a week to show.");
  }
  return json(await googleCalls(new Date(from), new Date(to)));
});

/**
 * GET or POST /api/push/stops — takes leads the CRM says shouldn't be
 * auto-dialed (booked, won, a bad fit) off the dialer's lists, and releases
 * the CRM's stop once that no longer applies (server/pushStops.ts). Answers
 * with what the run did.
 *
 * Who may run it:
 * - Vercel's schedule (vercel.json, every minute), which sends
 *   `Authorization: Bearer $CRON_SECRET`;
 * - a signed-in admin (their Supabase token), to run it by hand. An admin
 *   can add `?dry=1` to see what a run would send, without sending it.
 * Anyone else gets 401 / 403 and nothing runs.
 */

import { timingSafeEqual } from "node:crypto";
import { requireUser } from "../../server/auth.js";
import { HttpError, env, handle, json } from "../../server/http.js";
import { pushStops } from "../../server/pushStops.js";

/** True when the request carries this deployment's CRON_SECRET. */
function fromSchedule(request: Request): boolean {
  const secret = env("CRON_SECRET");
  if (!secret) return false;
  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}

const run = handle(async (request) => {
  const schedule = fromSchedule(request);
  if (!schedule) {
    const user = await requireUser(request);
    if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can run this.");
  }
  const dryRun = !schedule && new URL(request.url).searchParams.get("dry") === "1";
  const result = await pushStops({ dryRun });
  console.log("[push-stops]", JSON.stringify({ ...result, plan: undefined }));
  return json(result, result.errors.length ? 502 : 200);
});

export const GET = run;
export const POST = run;

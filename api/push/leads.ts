/**
 * GET or POST /api/push/leads — sends the leads added in the CRM to the dialer
 * list an admin picked in Settings (server/pushLeads.ts) and answers with what
 * the run did. Nothing is sent while no list is picked.
 *
 * Who may run it:
 * - Vercel's schedule (vercel.json, every minute), which sends
 *   `Authorization: Bearer $CRON_SECRET`;
 * - a signed-in admin (their Supabase token), to run it by hand. An admin can
 *   add `?dryRun=1` to see what a run would send, without sending anything.
 * Anyone else gets 401 / 403 and nothing runs.
 */

import { timingSafeEqual } from "node:crypto";
import { requireUser } from "../../server/auth.js";
import { HttpError, env, handle, json } from "../../server/http.js";
import { dryRunPush, runPush } from "../../server/pushLeads.js";

/** True when the request carries this deployment's CRON_SECRET. */
function fromSchedule(request: Request): boolean {
  const secret = env("CRON_SECRET");
  if (!secret) return false;
  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}

const run = handle(async (request) => {
  const scheduled = fromSchedule(request);
  if (!scheduled) {
    const user = await requireUser(request);
    if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can run the lead push.");
  }
  if (new URL(request.url).searchParams.get("dryRun") === "1") {
    if (scheduled) throw new HttpError(400, "invalid_request", "A dry run is for an admin, not the schedule.");
    return json(await dryRunPush());
  }
  const result = await runPush();
  console.log("[push-leads]", JSON.stringify(result));
  return json(result);
});

export const GET = run;
export const POST = run;

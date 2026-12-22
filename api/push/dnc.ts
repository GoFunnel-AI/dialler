/**
 * GET or POST /api/push/dnc — sends the CRM's Do Not Call leads to the dialer's
 * Do Not Call list, and takes off the ones the CRM added that are no longer
 * DNC (server/dncPush.ts). Answers with what the run did (counts only).
 *
 * Who may run it:
 * - Vercel's schedule (vercel.json, every minute), which sends
 *   `Authorization: Bearer $CRON_SECRET`;
 * - a signed-in admin (their Supabase token), to run it by hand.
 * Anyone else gets 401 / 403 and nothing runs.
 */

import { timingSafeEqual } from "node:crypto";
import { requireUser } from "../../server/auth.js";
import { pushDnc } from "../../server/dncPush.js";
import { HttpError, env, handle, json } from "../../server/http.js";

/** True when the request carries this deployment's CRON_SECRET. */
function fromSchedule(request: Request): boolean {
  const secret = env("CRON_SECRET");
  if (!secret) return false;
  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return sent.length === expected.length && timingSafeEqual(sent, expected);
}

const run = handle(async (request) => {
  if (!fromSchedule(request)) {
    const user = await requireUser(request);
    if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can run the Do Not Call push.");
  }
  const result = await pushDnc();
  if (result.error) console.error("[push-dnc]", JSON.stringify(result));
  else console.log("[push-dnc]", JSON.stringify(result));
  return json(result);
});

export const GET = run;
export const POST = run;

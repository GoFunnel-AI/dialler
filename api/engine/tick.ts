/**
 * GET or POST /api/engine/tick — one run of the list engine (server/engineRun.ts, plan §5.1). Run by Vercel's
 * schedule every minute, with `Authorization: Bearer $CRON_SECRET`, or by a signed-in admin.
 *
 * Does nothing unless CRM_ENGINE is `shadow` (evaluate and write who is on which list, never send) or `live`
 * (also send to the dialer, which further needs CRM_DIALER_SENDS=1 and sync_enabled on the list).
 */

import { timingSafeEqual } from "node:crypto";
import { requireUser } from "../../server/auth.js";
import { runEngineTick } from "../../server/engineRun.js";
import { HttpError, env, handle, json } from "../../server/http.js";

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
    if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can run the list engine.");
  }
  const result = await runEngineTick();
  if (result.mode !== "off") console.log("[engine-tick]", JSON.stringify(result));
  return json(result);
});

export const GET = run;
export const POST = run;

/**
 * GET or POST /api/sync/close — brings what is new or changed in Close into the CRM
 * (server/closeSync.ts). Run by Vercel's schedule every minute, with
 * `Authorization: Bearer $CRON_SECRET`, or by a signed-in admin.
 *
 * Does nothing unless CLOSE_SYNC is "1". `?dry=1` always works: it answers
 * what a run would do and saves nothing.
 */

import { timingSafeEqual } from "node:crypto";
import { requireUser } from "../../server/auth.js";
import { syncClose } from "../../server/closeSync.js";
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
    if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can run the Close sync.");
  }
  const dry = new URL(request.url).searchParams.get("dry") === "1";
  if (!dry && env("CLOSE_SYNC") !== "1") return json({ off: true });
  const result = await syncClose({ dry });
  console.log("[close-sync]", JSON.stringify(result));
  return json(result);
});

export const GET = run;
export const POST = run;

/**
 * GET /api/push/lists-sync — keeps the dialer lists in line with their smart
 * lists (server/listSync.ts). Only Vercel's schedule may run it (vercel.json,
 * every five minutes, `Authorization: Bearer $CRON_SECRET`).
 */

import { timingSafeEqual } from "node:crypto";
import { env, fail, handle, json } from "../../server/http.js";
import { runListSync } from "../../server/listSync.js";

export const GET = handle(async (request) => {
  const secret = env("CRON_SECRET");
  const sent = Buffer.from(request.headers.get("authorization") ?? "");
  const expected = Buffer.from(`Bearer ${secret}`);
  if (!secret || sent.length !== expected.length || !timingSafeEqual(sent, expected)) {
    return fail(401, "unauthorized", "Only the schedule can run this.");
  }
  const result = await runListSync();
  if (result.ran) console.log("[list-sync]", JSON.stringify(result));
  return json(result);
});

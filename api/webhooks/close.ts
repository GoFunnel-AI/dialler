/**
 * POST /api/webhooks/close — Close's webhooks for the list engine (plan §5.2; rules in server/closeWebhook.ts,
 * writes in server/closeWebhookStore.ts).
 *
 * - Every request must carry Close's signature (`close-sig-hash` over `close-sig-timestamp` + the raw body, key =
 *   CLOSE_WEBHOOK_SECRET, hex), at most 73 hours old: otherwise 401, and nothing is read or written.
 * - A repeat of an event (same id and date_updated) answers 200 and changes nothing.
 * - Answers within Close's 15 seconds: new leads, new contacts and meeting changes are read from Close and evaluated
 *   after the answer (waitUntil); everything else is marked for the minute sync to read again.
 * - Off (200, nothing saved) unless CLOSE_SYNC is "1", like the minute sync. Dark until the owner creates the Close
 *   subscription and sets CLOSE_WEBHOOK_SECRET; this code never subscribes or writes to Close.
 */

import { waitUntil } from "@vercel/functions";
import { receiveCloseWebhook } from "../../server/closeWebhook.js";
import { claimCloseEvent, closeWebhookWork, markCloseRefresh } from "../../server/closeWebhookStore.js";
import { env, handle, json } from "../../server/http.js";

export const POST = handle(async (request) => {
  const secret = env("CLOSE_WEBHOOK_SECRET");
  if (!secret) console.error("[close-webhook] CLOSE_WEBHOOK_SECRET is not set on this server");
  const raw = await request.text();
  const result = await receiveCloseWebhook(raw, request.headers, {
    secret,
    now: Date.now(),
    enabled: env("CLOSE_SYNC") === "1",
    claim: claimCloseEvent,
    markRefresh: (event) => markCloseRefresh(event.closeLeadId!, event.version),
    work: closeWebhookWork,
  });
  if (result.background) waitUntil(result.background);
  return json(result.body, result.status);
});

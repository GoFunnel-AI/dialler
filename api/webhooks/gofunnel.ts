/**
 * POST /api/webhooks/gofunnel — the dialer's webhooks: calls (outbound and
 * inbound, missed ones too) and texts, saved on the right lead's timeline.
 * Registered in the dialer for the events in `HANDLED_EVENTS`
 * (server/dialerEvents.ts).
 *
 * - Every request must carry the dialer's signature, made with
 *   GOFUNNEL_WEBHOOK_SECRET within the last five minutes: otherwise 401, and
 *   nothing is read or written.
 * - A repeat of an event already saved answers 200 and changes nothing.
 * - A "Send test" from the dialer's settings (`test: true`) is checked and
 *   answered, never saved.
 * - 2xx only once everything is saved; any failure answers 5xx so the dialer
 *   retries (it does for about five hours).
 */

import { parseEvent, verifySignature } from "../../server/dialerEvents.js";
import { saveDialerEvent } from "../../server/dialerStore.js";
import { env, fail, handle, json } from "../../server/http.js";

/** Far more than any call or text event needs. */
const MAX_BODY_CHARS = 512 * 1024;

export const POST = handle(async (request) => {
  const secret = env("GOFUNNEL_WEBHOOK_SECRET");
  if (!secret) {
    console.error("[dialer-webhook] GOFUNNEL_WEBHOOK_SECRET is not set on this server");
    return fail(503, "not_configured", "Dialer webhooks aren't set up on this server yet.");
  }
  const raw = await request.text();
  if (raw.length > MAX_BODY_CHARS) return fail(413, "too_large", "The event is too large.");
  if (!verifySignature(secret, raw, request.headers.get("x-gofunnel-signature"), Date.now())) {
    return fail(401, "bad_signature", "The signature is missing, wrong or too old.");
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return fail(422, "invalid_event", "The event is not valid JSON.");
  }
  const event = parseEvent(body);
  if ("error" in event) {
    console.error("[dialer-webhook] unreadable event", event.error);
    return fail(422, "invalid_event", event.error);
  }
  if ("ignored" in event) return json({ ok: true, ignored: event.ignored });
  if (event.test) return json({ ok: true, test: true, saved: [] });

  const result = await saveDialerEvent(event);
  return json({ ok: true, event: event.eventId, ...result });
});

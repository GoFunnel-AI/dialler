/**
 * GET /api/dialer/recording?callId=<dialer call id> — a fresh link to a
 * call's recording, for the play button on the lead timeline. The link
 * GoFunnel gives works for about an hour, so the page asks each time.
 */

import { requireUser } from "../../server/auth.js";
import { gofunnelRecordingUrl } from "../../server/gofunnel.js";
import { fail, handle, json } from "../../server/http.js";

const CALL_ID = /^[A-Za-z0-9_.:-]{1,100}$/;

export const GET = handle(async (request) => {
  await requireUser(request);
  const callId = new URL(request.url).searchParams.get("callId") ?? "";
  if (!CALL_ID.test(callId)) return fail(400, "invalid_request", "That call has no recording.");
  const url = await gofunnelRecordingUrl(callId);
  if (!url) return fail(404, "no_recording", "The recording isn't ready yet. Try again in a few minutes.");
  return json({ url });
});

/**
 * Texts to a lead, through the dialer (see server/texts.ts).
 *
 * - `GET /api/texts` → `{ enabled }`: whether texting is switched on, so the
 *   composer can say so before anyone types.
 * - `POST /api/texts` with `{ leadId, contactId, body, idempotencyKey, auto? }`
 *   → `{ activity }`, the text as logged on the lead's timeline.
 *   While texting is off: 403 `texting_off`, nothing sent, nothing logged.
 */

import { requireUser } from "../server/auth.js";
import { handle, json, readJson } from "../server/http.js";
import { sendLeadText, textingOn, type TextRequest } from "../server/texts.js";

export const GET = handle(async (request) => {
  await requireUser(request);
  return json({ enabled: textingOn() });
});

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  const input = await readJson<TextRequest>(request);
  const activity = await sendLeadText(user, input);
  return json({ activity });
});

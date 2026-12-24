/**
 * GET /api/engine/status — the list engine at a glance, for admins (plan §5.6): the switches, the last tick,
 * who is on each list, sends waiting or failed, the last error and how fast Urgent adds reach the dialer.
 */

import { requireUser } from "../../server/auth.js";
import { engineStatus } from "../../server/engineStatus.js";
import { HttpError, handle, json } from "../../server/http.js";

export const GET = handle(async (request) => {
  const user = await requireUser(request);
  if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can see the list engine.");
  return json(await engineStatus());
});

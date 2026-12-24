/**
 * The list engine's go-live (plan §4.5), for admins.
 *
 * - POST: marks every lead to be evaluated. The ticks take 300 a minute; each lead's first evaluation places it
 *   from its history (its latest arrival, not "now"), by the same rules as live. Sends nothing by itself: in
 *   shadow mode it only fills the memberships.
 * - GET: the dry-run report: how many leads were evaluated, and per list who is on it and who is held back (why).
 */

import { requireUser } from "../../server/auth.js";
import { bootstrapReport, markEveryLead } from "../../server/engineStatus.js";
import { HttpError, handle, json } from "../../server/http.js";

async function admin(request: Request) {
  const user = await requireUser(request);
  if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can start the list engine's go-live.");
}

export const GET = handle(async (request) => {
  await admin(request);
  return json(await bootstrapReport());
});

export const POST = handle(async (request) => {
  await admin(request);
  const result = await markEveryLead();
  console.log("[engine-bootstrap]", JSON.stringify(result));
  return json(result);
});

/**
 * "Send to dialer" on a smart list (server/listSync.ts).
 *
 * GET  — anyone signed in: the smart lists that feed the dialer. With
 *        `?view=<id>`: also how many of that list's leads the dialer would get.
 * POST — admins only: `{ viewId, campaignId }` sends the list to that campaign;
 *        `{ viewId, off: true }` takes it off. Both start syncing straight
 *        away; a long list finishes over the next runs.
 */

import { DIALER_VIEWS } from "../../src/lib/dialerViews.js";
import { requireUser } from "../../server/auth.js";
import { HttpError, handle, json, readJson } from "../../server/http.js";
import { UUID } from "../../server/inputs.js";
import { linkList, listsAnswer, runListSync, unlinkList } from "../../server/listSync.js";

function knownView(viewId: unknown): string {
  if (typeof viewId !== "string" || !Object.hasOwn(DIALER_VIEWS, viewId)) {
    throw new HttpError(400, "unknown_view", "That list can't be sent to the dialer.");
  }
  return viewId;
}

export const GET = handle(async (request) => {
  const user = await requireUser(request);
  const view = new URL(request.url).searchParams.get("view");
  return json(await listsAnswer(user.role === "admin", view === null ? undefined : knownView(view)));
});

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can send a list to the dialer.");
  const body = await readJson<{ viewId: unknown; campaignId: unknown; off: unknown }>(request);
  const viewId = knownView(body.viewId);
  if (body.off === true) {
    await unlinkList(viewId);
  } else {
    if (typeof body.campaignId !== "string" || !UUID.test(body.campaignId)) {
      throw new HttpError(400, "invalid_request", "Pick a campaign first.");
    }
    await linkList(viewId, body.campaignId, user.displayName);
  }
  const result = await runListSync({ force: true });
  console.log("[list-sync]", body.off === true ? "off" : "on", viewId, "by", user.displayName, JSON.stringify(result));
  return json(await listsAnswer(true, viewId));
});

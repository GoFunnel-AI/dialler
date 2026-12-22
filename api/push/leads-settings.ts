/**
 * The Settings section "Dialer list for leads added here" (server/pushLeads.ts).
 *
 * GET  — anyone signed in: the chosen list (or none) and what the push has done.
 *        An admin also gets the dialer's lists to pick from.
 * POST — admins only: `{ listId: "<dialer list id>" }` picks the list new CRM
 *        leads go to; `{ listId: null }` switches the push off.
 */

import { requireUser } from "../../server/auth.js";
import { HttpError, handle, json, readJson } from "../../server/http.js";
import { UUID } from "../../server/inputs.js";
import { chooseList, dialerLists, readPushStatus, type DialerListChoice } from "../../server/pushLeads.js";

export const GET = handle(async (request) => {
  const user = await requireUser(request);
  const status = await readPushStatus();
  const canChange = user.role === "admin";
  let lists: DialerListChoice[] | undefined;
  let listsError: string | undefined;
  if (canChange) {
    try {
      lists = await dialerLists();
    } catch (err) {
      listsError = err instanceof HttpError ? err.message : "Could not read the dialer's lists. Try again.";
    }
  }
  return json({ ...status, canChange, lists, listsError });
});

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can pick the dialer list.");
  const body = await readJson<{ listId: unknown }>(request);
  if (!("listId" in body)) throw new HttpError(400, "invalid_request", "Send listId: a dialer list id, or null to switch off.");
  if (body.listId === null) return json({ ...(await chooseList(null, user.displayName)), canChange: true });
  if (typeof body.listId !== "string" || !UUID.test(body.listId)) {
    throw new HttpError(400, "invalid_request", "listId must be a dialer list id, or null to switch off.");
  }
  const lists = await dialerLists();
  const list = lists.find((l) => l.id === body.listId);
  if (!list) throw new HttpError(400, "unknown_list", "That list isn't in the dialer anymore. Reload and pick again.");
  const status = await chooseList({ id: list.id, name: list.name }, user.displayName);
  return json({ ...status, canChange: true, lists });
});

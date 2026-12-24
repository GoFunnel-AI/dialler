/**
 * POST /api/engine/poke with `{ leadId }`: asks the list engine to re-check
 * this lead on its next tick (server/enginePoke.ts). Any signed-in team
 * member; the browser sends it after a claim is saved. Answers `{ ok: true }`,
 * or 404 when the lead doesn't exist.
 */

import { requireUser } from "../../server/auth.js";
import { pokeLead, pokeLeadId } from "../../server/enginePoke.js";
import { HttpError, handle, json, readJson } from "../../server/http.js";

export const POST = handle(async (request) => {
  await requireUser(request);
  const leadId = pokeLeadId(await readJson<{ leadId: unknown }>(request));
  if (!(await pokeLead(leadId))) throw new HttpError(404, "not_found", "That lead doesn't exist.");
  return json({ ok: true });
});

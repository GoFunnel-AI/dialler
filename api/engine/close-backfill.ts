/**
 * The go-live Close backfills, for admins, run here on Vercel (where the Close key and the CRM database are), in
 * bounded batches that carry on where the last call stopped (server/closeBackfill.ts). Close: GET only.
 *
 * - POST ?kind=copy&batch=N   — every CRM lead's `close` copy (default 1000 Close leads a call, max 2000).
 * - POST ?kind=calls&batch=N  — Close call history for leads that arrived in the last 30 days, after the engine has
 *   evaluated every lead (default 25 leads a call, max 100).
 * - Add `&dry=1` to see what the next batch would write (writes nothing, the cursor stays); `&reset=1` to start over.
 * - GET: how far each one has got.
 * Call POST again until it answers `done: true`.
 */

import { requireUser } from "../../server/auth.js";
import { backfillProgress, batchSize, callsBatch, copyBatch, resetBackfill, type BackfillKind } from "../../server/closeBackfill.js";
import { HttpError, handle, json } from "../../server/http.js";

async function admin(request: Request) {
  const user = await requireUser(request);
  if (user.role !== "admin") throw new HttpError(403, "admins_only", "Only an admin can run the Close backfills.");
}

export const GET = handle(async (request) => {
  await admin(request);
  return json(await backfillProgress());
});

export const POST = handle(async (request) => {
  await admin(request);
  const q = new URL(request.url).searchParams;
  const kind = q.get("kind") as BackfillKind | null;
  if (kind !== "copy" && kind !== "calls") throw new HttpError(400, "invalid_request", "Send kind=copy or kind=calls.");
  if (q.get("reset") === "1") await resetBackfill(kind);
  const dry = q.get("dry") === "1";
  const result = kind === "copy" ? await copyBatch(batchSize(q.get("batch"), 1000, 2000), dry) : await callsBatch(batchSize(q.get("batch"), 25, 100), dry);
  console.log("[close-backfill]", JSON.stringify({ kind, dry, thisCall: result.thisCall, done: result.done }));
  return json(result);
});

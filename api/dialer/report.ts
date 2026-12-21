/**
 * GET /api/dialer/report?range=today|wtd|mtd — the Reports page's dialer
 * numbers. Two answers from the dialer MCP `report` tool, asked one after the
 * other (the dialer runs one report at a time per workspace): the overview
 * (headline + dials by hour) and the agents table, trimmed to what the page
 * shows (`src/lib/dialerReportShape.ts`). Read-only.
 *
 * Each range's answer is kept for 60 s on this server instance, and reports
 * on this instance run in line, never two at once, so page loads and range
 * switches don't each start a report on the dialer.
 *
 * Ranges are the dialer's own, in the workspace's timezone: its weeks start
 * on Monday.
 */

import { requireUser } from "../../server/auth.js";
import { gofunnelTool } from "../../server/gofunnel.js";
import { HttpError, handle, json } from "../../server/http.js";
import {
  DIALER_RANGES,
  trimReport,
  type DialerRange,
  type DialerReport,
} from "../../src/lib/dialerReportShape.js";

const FRESH_MS = 60_000;

const cache = new Map<DialerRange, { at: number; report: DialerReport }>();
const pending = new Map<DialerRange, Promise<DialerReport>>();
let line: Promise<unknown> = Promise.resolve();

/** Runs `job` once every report already asked for on this instance is done. */
function inLine<T>(job: () => Promise<T>): Promise<T> {
  const run = line.then(job, job);
  line = run.catch(() => undefined);
  return run;
}

async function readReport(range: DialerRange): Promise<DialerReport> {
  const overview = await gofunnelTool("report", { view: "overview", range, groupBy: "hour" });
  const agents = await gofunnelTool("report", { view: "agents", range });
  return trimReport(range, overview, agents);
}

function rangeOf(request: Request): DialerRange {
  const range = new URL(request.url).searchParams.get("range") ?? "";
  if (!(DIALER_RANGES as readonly string[]).includes(range)) {
    throw new HttpError(400, "invalid_range", `range must be one of: ${DIALER_RANGES.join(", ")}.`);
  }
  return range as DialerRange;
}

export const GET = handle(async (request) => {
  await requireUser(request);
  const range = rangeOf(request);

  const hit = cache.get(range);
  if (hit && Date.now() - hit.at < FRESH_MS) return json(hit.report);

  let job = pending.get(range);
  if (!job) {
    job = inLine(() => readReport(range))
      .then((report) => {
        cache.set(range, { at: Date.now(), report });
        return report;
      })
      .finally(() => pending.delete(range));
    pending.set(range, job);
  }
  return json(await job);
});

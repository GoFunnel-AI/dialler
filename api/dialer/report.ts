/**
 * GET /api/dialer/report?range=today|wtd|mtd — the Reports page's dialer
 * numbers. Two answers from the dialer MCP `report` tool, asked one after the
 * other (the dialer runs one report at a time per workspace): the overview
 * (headline + dials by hour) and the agents table, trimmed to what the page
 * shows (`src/lib/dialerReportShape.ts`). Read-only.
 *
 * Each range's answer is kept for 60 s on this server instance, and reports
 * on this instance run in line, never two at once, so page loads and range
 * switches don't each start a report on the dialer. A report that takes
 * longer than 50 s is given up on (504), so one hung call can't hold up the
 * line. The line is per instance: two instances asking at once can still get
 * the dialer's own "busy" refusal, which the page shows with a Try again.
 *
 * Ranges are the dialer's own, in the workspace's timezone: its weeks start
 * on Monday.
 *
 * The answer also carries `me`: the caller's own dials in the range (the top
 * bar's "Dials"), matched here by their dialer seat (`myDials`). Finding the
 * seat needs the dialer's agent directory (REST, not a report). It is asked
 * alongside the report and given up on after 10 s, and its answer, a failed
 * one too, is kept 60 s on this instance, so a slow or broken directory never
 * holds up the report or gets asked on every poll. Without a seat, or when the
 * directory can't be read, `me` has no number and says why; the report itself
 * still comes back.
 */

import { requireUser } from "../../server/auth.js";
import { gofunnelRest, gofunnelTool } from "../../server/gofunnel.js";
import { HttpError, handle, json } from "../../server/http.js";
import {
  DIALER_RANGES,
  NOT_OBSERVED,
  myDials,
  trimReport,
  type DialerDirectoryAgent,
  type DialerRange,
  type DialerReport,
  type DialerReportWithMe,
  type MyDials,
} from "../../src/lib/dialerReportShape.js";

const FRESH_MS = 60_000;
const GIVE_UP_MS = 50_000;
const DIRECTORY_GIVE_UP_MS = 10_000;

const cache = new Map<DialerRange, { at: number; report: DialerReport }>();
const pending = new Map<DialerRange, Promise<DialerReport>>();
let line: Promise<unknown> = Promise.resolve();

/** Runs `job` once every report already asked for on this instance is done. */
function inLine<T>(job: () => Promise<T>): Promise<T> {
  const run = line.then(job, job);
  line = run.catch(() => undefined);
  return run;
}

/** `work`, or a 504 once it has taken longer than `ms`. */
function giveUpAfter<T>(work: Promise<T>, ms = GIVE_UP_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new HttpError(504, "dialer_timeout", "The dialer took too long to answer. Try again in a moment.")),
      ms,
    );
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

async function readReport(range: DialerRange): Promise<DialerReport> {
  const overview = await gofunnelTool("report", { view: "overview", range, groupBy: "hour" });
  const agents = await gofunnelTool("report", { view: "agents", range });
  return trimReport(range, overview, agents);
}

let directory: { at: number; agents: Promise<DialerDirectoryAgent[]> } | null = null;

/** Every page of the dialer's agent directory (100 a page; stops at 20 pages). */
async function readDirectory(): Promise<DialerDirectoryAgent[]> {
  type Page = {
    data?: { id?: unknown; name?: unknown; email?: unknown }[];
    has_more?: boolean;
    next_after?: string | null;
    error?: { code: string; message: string };
  };
  const agents: DialerDirectoryAgent[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const query: string = after ? `&after=${encodeURIComponent(after)}` : "";
    const { status, body } = await gofunnelRest<Page>("GET", `/agents?limit=100${query}`);
    if (body.error) throw new HttpError(status, body.error.code, body.error.message);
    for (const a of body.data ?? []) {
      if (typeof a.id !== "string") continue;
      agents.push({
        id: a.id,
        name: typeof a.name === "string" ? a.name : "",
        email: typeof a.email === "string" ? a.email : null,
      });
    }
    if (!body.has_more || !body.next_after) break;
    after = body.next_after;
  }
  return agents;
}

/**
 * The directory, given up on after DIRECTORY_GIVE_UP_MS. Its answer is kept
 * FRESH_MS on this instance, a failed one too, so a broken directory is asked
 * at most once a minute however many people are polling.
 */
function directoryNow(): Promise<DialerDirectoryAgent[]> {
  if (directory && Date.now() - directory.at < FRESH_MS) return directory.agents;
  const agents = giveUpAfter(readDirectory(), DIRECTORY_GIVE_UP_MS);
  agents.catch(() => undefined); // `meOf` reads the failure; this keeps an unread one quiet.
  directory = { at: Date.now(), agents };
  return agents;
}

async function meOf(
  dialerAgent: string | null,
  report: DialerReport,
  seats: Promise<DialerDirectoryAgent[]> | null,
): Promise<MyDials> {
  if (!dialerAgent || !seats) return myDials(report.agents, [], null);
  try {
    return myDials(report.agents, await seats, dialerAgent);
  } catch (err) {
    const why = err instanceof HttpError ? err.message : "Could not look up your dialer seat. Try again in a minute.";
    return { dials: NOT_OBSERVED, why };
  }
}

function rangeOf(request: Request): DialerRange {
  const range = new URL(request.url).searchParams.get("range") ?? "";
  if (!(DIALER_RANGES as readonly string[]).includes(range)) {
    throw new HttpError(400, "invalid_range", `range must be one of: ${DIALER_RANGES.join(", ")}.`);
  }
  return range as DialerRange;
}

/** The range's report: kept FRESH_MS, asked at most once at a time per range, in line with the others. */
function reportNow(range: DialerRange): Promise<DialerReport> {
  const hit = cache.get(range);
  if (hit && Date.now() - hit.at < FRESH_MS) return Promise.resolve(hit.report);

  let job = pending.get(range);
  if (!job) {
    job = inLine(() => giveUpAfter(readReport(range)))
      .then((report) => {
        cache.set(range, { at: Date.now(), report });
        return report;
      })
      .finally(() => pending.delete(range));
    pending.set(range, job);
  }
  return job;
}

export const GET = handle(async (request) => {
  const user = await requireUser(request);
  const range = rangeOf(request);
  // Asked alongside the report, so a cold report and the directory don't add up.
  const seats = user.dialerAgent ? directoryNow() : null;
  const report = await reportNow(range);
  const answer: DialerReportWithMe = { ...report, me: await meOf(user.dialerAgent, report, seats) };
  return json(answer);
});

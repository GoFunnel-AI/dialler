/**
 * The Reports page's dialer numbers: the shape `GET /api/dialer/report` sends,
 * the trimming that builds it from the dialer's `report` tool answers, and the
 * small helpers the page reads it with. Also the caller's own dials (`myDials`),
 * which the top bar shows. No imports on purpose: the server
 * function (`api/dialer/report.ts`) and the browser both use this file.
 *
 * The dialer's own rules (its `report` tool description), kept here:
 * - Connect rate is ALWAYS `uniqueConnectRate`: people reached ÷ people
 *   dialed. Nothing is ever divided by dials to make a rate.
 * - `dials`, `agentDials` and `conversations` count CALLS; `uniqueDials` and
 *   `uniqueConnects` count PEOPLE.
 * - "not_observed" means nothing was recorded. It is not zero: show "—".
 *   A figure the answer leaves out is treated the same way.
 * - Hourly rows carry no connect figure, and per agent there is no connect
 *   rate, so neither is sent to the page.
 */

export const DIALER_RANGES = ["today", "wtd", "mtd"] as const;
export type DialerRange = (typeof DIALER_RANGES)[number];

export const NOT_OBSERVED = "not_observed";
export type Figure = number | typeof NOT_OBSERVED;

export interface DialerHeadline {
  /** Calls placed. */
  dials: Figure;
  /** People dialed, each once. */
  uniqueDials: Figure;
  /** People reached at least once, each once. */
  uniqueConnects: Figure;
  /** The connect rate: uniqueConnects ÷ uniqueDials, a fraction. */
  uniqueConnectRate: Figure;
  /** Handled calls with real talk time. */
  conversations: Figure;
  /** conversations ÷ calls that reached a live person, a fraction. */
  conversationRate: Figure;
}

export interface DialerAgentRow {
  /** The GoFunnel agent id; null for an idle agent (the dialer names those only). */
  id: string | null;
  name: string;
  /** Nothing dialed, nobody signed in, in this range. */
  idle: boolean;
  /** Calls: the agent's share of the dials (fractional; shown rounded). */
  agentDials: Figure;
  /** People dialed by this agent. */
  uniqueDials: Figure;
  /** People this agent reached. */
  uniqueConnects: Figure;
  /** Calls. */
  conversations: Figure;
  talkSecs: Figure;
  loggedInSecs: Figure;
  /** The dialer's own: agentDials ÷ logged-in hours. */
  agentDialsPerHour: Figure;
}

export interface DialerReport {
  range: DialerRange;
  /** The dialer's own window (its weeks start on Monday), in the workspace's timezone. */
  window: { timezone: string; startDay: string; endDay: string } | null;
  generatedAt: string | null;
  headline: DialerHeadline;
  /** Dials (calls) by hour of day, index 0–23, in `window.timezone`. */
  byHour: Figure[];
  agents: DialerAgentRow[];
  /** Dials no agent row carries (pooled seats, no Ready agent). */
  unassignedDials: Figure;
  /** Measures the dialer says have a gap, in its words. */
  caveats: string[];
}

/** One agent in the dialer's directory (`GET /api/v1/dialer/agents`). */
export interface DialerDirectoryAgent {
  id: string;
  name: string;
  email: string | null;
}

/** The signed-in person's own dials in the range, matched on the server by their dialer seat. */
export interface MyDials {
  /** Calls they placed (fractional; shown rounded). An idle agent's is a recorded 0. */
  dials: Figure;
  /** Why there is no number, fit for a tooltip; null when there is one. */
  why: string | null;
}

/** What `GET /api/dialer/report` sends: the report, plus the caller's own dials. */
export interface DialerReportWithMe extends DialerReport {
  me: MyDials;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const objs = (v: unknown): Obj[] => (Array.isArray(v) ? v.filter(isObj) : []);
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);

/** A timezone the browser can format with (an unknown one would throw while drawing the page). */
function knownZone(v: unknown): string | null {
  const zone = str(v);
  if (!zone) return null;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: zone });
    return zone;
  } catch {
    return null;
  }
}

/** A number the dialer recorded, or "not_observed" (also for anything missing or not a number). */
export function figure(v: unknown): Figure {
  return typeof v === "number" && Number.isFinite(v) ? v : NOT_OBSERVED;
}

export function isObserved(f: Figure | null | undefined): f is number {
  return typeof f === "number";
}

function agentRow(row: Obj): DialerAgentRow {
  return {
    id: str(row.dialerUserId),
    name: str(row.name) ?? "Unnamed agent",
    idle: false,
    agentDials: figure(row.agentDials),
    uniqueDials: figure(row.uniqueDials),
    uniqueConnects: figure(row.uniqueConnects),
    conversations: figure(row.conversations),
    talkSecs: figure(row.talkSecs),
    loggedInSecs: figure(row.loggedInSecs),
    agentDialsPerHour: figure(row.agentDialsPerHour),
  };
}

/**
 * An agent the dialer lists under `idle`: its dials, handled calls, talk and
 * signed-in time were exactly 0, so those are recorded zeros. The dialer says
 * nothing about their people counts, so those are not observed (as for any
 * row that leaves them out). With no hours there is no per-hour rate.
 */
function idleRow(name: string): DialerAgentRow {
  return {
    id: null,
    name,
    idle: true,
    agentDials: 0,
    uniqueDials: NOT_OBSERVED,
    uniqueConnects: NOT_OBSERVED,
    conversations: 0,
    talkSecs: 0,
    loggedInSecs: 0,
    agentDialsPerHour: NOT_OBSERVED,
  };
}

/** The dialer's measure keys in the words the Reports page uses. */
const MEASURE_WORDS: Record<string, string> = {
  dialer_dials: "Dials",
  dialer_unique_dials: "People dialed",
  dialer_connects: "Pickups",
  dialer_unique_connects: "Pickups",
  dialer_conversations: "Conversations",
  dialer_talk: "Talk time",
};

/** "dialer_unique_dials" -> "People dialed"; an unknown key loses its prefix and underscores. */
function measureWords(key: string | null | undefined): string | undefined {
  if (!key) return undefined;
  if (MEASURE_WORDS[key]) return MEASURE_WORDS[key];
  const plain = key.replace(/^dialer_/, "").replace(/_/g, " ").trim();
  return plain ? plain[0].toUpperCase() + plain.slice(1) : undefined;
}

function caveatsOf(provenance: unknown): string[] {
  if (!isObj(provenance)) return [];
  return objs(provenance.caveats)
    .map((c) => {
      const what = measureWords(str(c.measure) ?? str(c.metric) ?? str(c.name) ?? str(c.key));
      const status = str(c.status);
      const why = str(c.note) ?? (status === "not_observed" ? "not recorded" : status);
      return [what, why].filter(Boolean).join(": ");
    })
    .filter(Boolean);
}

/** The page's report from the `report` tool's overview (groupBy hour) and agents answers. */
export function trimReport(range: DialerRange, overview: unknown, agents: unknown): DialerReport {
  const o = isObj(overview) ? overview : {};
  const a = isObj(agents) ? agents : {};
  const h = isObj(o.headline) ? o.headline : {};

  const byHour: Figure[] = Array.from({ length: 24 }, () => NOT_OBSERVED);
  for (const row of objs(o.byHour)) {
    const hour = row.hour;
    if (typeof hour === "number" && Number.isInteger(hour) && hour >= 0 && hour < 24) {
      byHour[hour] = figure(row.dials);
    }
  }

  const provenance = isObj(o.provenance) ? o.provenance : isObj(a.provenance) ? a.provenance : {};
  const w = isObj(provenance.window) ? provenance.window : {};
  const timezone = knownZone(w.timezone);
  const startDay = str(w.startDay);
  const endDay = str(w.endDay);

  const idle = Array.isArray(a.idle) ? a.idle.filter((n): n is string => typeof n === "string") : [];
  const caveats = [...new Set([...caveatsOf(o.provenance), ...caveatsOf(a.provenance)])];

  return {
    range,
    window: timezone && startDay && endDay ? { timezone, startDay, endDay } : null,
    generatedAt: str(provenance.generatedAt),
    headline: {
      dials: figure(h.dials),
      uniqueDials: figure(h.uniqueDials),
      uniqueConnects: figure(h.uniqueConnects),
      uniqueConnectRate: figure(h.uniqueConnectRate),
      conversations: figure(h.conversations),
      conversationRate: figure(h.conversationRate),
    },
    byHour,
    agents: [...objs(a.rows).map(agentRow), ...idle.map(idleRow)],
    unassignedDials: isObj(a.unassigned) ? figure(a.unassigned.agentDials) : NOT_OBSERVED,
    caveats,
  };
}

/**
 * The caller's own dials: their seat (`dialerAgent`, a GoFunnel agent id or
 * email) is found in the dialer's directory, then their report row by that
 * agent's id. An idle agent is named only, so it is matched by the dialer's
 * exact name for that id, and only when no other agent has that name. Never
 * by the CRM's display name. No row found is not a 0: `dials` is then
 * "not_observed" and `why` says why.
 */
export function myDials(
  agents: DialerAgentRow[],
  directory: DialerDirectoryAgent[],
  dialerAgent: string | null,
): MyDials {
  const none = (why: string): MyDials => ({ dials: NOT_OBSERVED, why });
  if (!dialerAgent?.trim()) return none("No dialer seat yet.");

  const key = dialerAgent.trim().toLowerCase();
  const seat = directory.find((a) => a.id.toLowerCase() === key || a.email?.toLowerCase() === key);
  if (!seat) return none("Your dialer seat was not found in the dialer. Ask an admin to check it.");

  const row = agents.find((r) => r.id === seat.id);
  if (row) {
    return isObserved(row.agentDials) ? { dials: row.agentDials, why: null } : none("The dialer has not counted your dials yet.");
  }
  const nameIsUnique = directory.filter((a) => a.name === seat.name).length === 1;
  if (nameIsUnique && agents.some((r) => r.idle && r.name === seat.name)) return { dials: 0, why: null };
  return none("The dialer's report has no row for your seat yet.");
}

/** a ÷ b when both were recorded; null when b is 0 (nothing to divide by). */
export function ratio(a: Figure, b: Figure): Figure | null {
  if (!isObserved(a) || !isObserved(b)) return NOT_OBSERVED;
  return b === 0 ? null : a / b;
}

/** The sum, or "not_observed" when any part was not recorded. */
export function sumFigures(values: Figure[]): Figure {
  let total = 0;
  for (const v of values) {
    if (!isObserved(v)) return NOT_OBSERVED;
    total += v;
  }
  return total;
}

/**
 * The team's dials per logged-in hour: the agents' dials ÷ their logged-in
 * hours, the same rule as the dialer's per-agent `agentDialsPerHour`, over
 * every agent row. Null when nobody logged in.
 */
export function teamDialsPerHour(agents: DialerAgentRow[]): Figure | null {
  const dials = sumFigures(agents.map((r) => r.agentDials));
  const secs = sumFigures(agents.map((r) => r.loggedInSecs));
  return ratio(dials, isObserved(secs) ? secs / 3600 : secs);
}

export interface LeaderRow<C> {
  name: string;
  /** The dialer agent with this name, or null (no agent by that name, or no dialer numbers yet). */
  dialer: DialerAgentRow | null;
  /** The CRM person with this name, or null. */
  crm: C | null;
}

const nameKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/**
 * One leaderboard: the dialer's agents (most dials first, idle ones last),
 * each joined by name to the CRM person of the same name, then the CRM people
 * no agent matched. Without dialer numbers (`agents` null) it is the CRM
 * people alone.
 */
export function leaderboardRows<C extends { name: string }>(
  agents: DialerAgentRow[] | null,
  people: C[],
): LeaderRow<C>[] {
  if (!agents) return people.map((p) => ({ name: p.name, dialer: null, crm: p }));
  const byName = new Map(people.map((p) => [nameKey(p.name), p]));
  const dials = (r: DialerAgentRow) => (isObserved(r.agentDials) ? r.agentDials : -1);
  const sorted = [...agents].sort((x, y) => Number(x.idle) - Number(y.idle) || dials(y) - dials(x));
  const used = new Set<string>();
  const rows: LeaderRow<C>[] = sorted.map((agent) => {
    const key = nameKey(agent.name);
    const crm = used.has(key) ? null : (byName.get(key) ?? null);
    if (crm) used.add(key);
    return { name: agent.name, dialer: agent, crm };
  });
  for (const p of people) {
    if (!used.has(nameKey(p.name))) rows.push({ name: p.name, dialer: null, crm: p });
  }
  return rows;
}

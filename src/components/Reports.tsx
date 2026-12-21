import { useMemo, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import {
  formatPct,
  formatSpeed,
  formatTalk,
  paceColor,
  partsET,
  type Pace,
} from "../lib/format";
import {
  RATE_METRICS,
  SETTER_TARGET,
  buildDashboard,
  heatmapMax,
  scaledTarget,
  type HeatmapSetterKey,
  type RangeKey,
  type RateKey,
  type SetterStats,
} from "../lib/metrics";
import { useDialerReport, type DialerReportState } from "../lib/dialerReport";
import {
  NOT_OBSERVED,
  isObserved,
  leaderboardRows,
  ratio,
  sumFigures,
  teamDialsPerHour,
  type DialerAgentRow,
  type DialerReport,
  type Figure,
} from "../lib/dialerReportShape";
import { DPL_TARGET_HIGH, DPL_TARGET_LOW, useCrm } from "../state/CrmContext";
import { SETTERS } from "../data/seed";
import { Avatar, useDismiss } from "./ui";

const RANGES: { id: RangeKey; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "wtd", label: "WTD" },
  { id: "mtd", label: "MTD" },
];
const RANGE_LABEL: Record<RangeKey, string> = { today: "Today", wtd: "WTD", mtd: "MTD" };

const HOURS = ["8a", "9a", "10a", "11a", "12p", "1p", "2p", "3p", "4p", "5p", "6p", "7p"];
/** Hour of day (0–23) of the first heatmap column (8a). */
const FIRST_HOUR = 8;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The dialer's "not_observed": nothing was recorded, which is not zero. */
const NOTHING_RECORDED = "Nothing recorded";

function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

/** A dialer count as a whole number, or "—" when it was not recorded. */
function countText(f: Figure | null | undefined): string {
  return isObserved(f) ? String(Math.round(f)) : "—";
}

/** A dialer fraction (0.25) as "25%", or "—". */
function fracPct(f: Figure | null | undefined): string {
  return isObserved(f) ? `${Math.round(f * 100)}%` : "—";
}

function obs(f: Figure | null | undefined): number | null {
  return isObserved(f) ? f : null;
}

function nothingTitle(f: Figure | null | undefined): string | undefined {
  return f === NOT_OBSERVED ? NOTHING_RECORDED : undefined;
}

function paceClass(pace: Pace, strong = false): string {
  if (pace === "green") return strong ? "border-emerald-500 text-emerald-700" : "text-emerald-700";
  if (pace === "amber") return strong ? "border-amber-500 text-amber-700" : "text-amber-700";
  if (pace === "red") return strong ? "border-rose-500 text-rose-700" : "text-rose-700";
  return strong ? "border-slate-200 text-slate-900" : "text-slate-700";
}

function dplPaceOf(dpl: number | null): Pace {
  if (dpl == null || dpl === 0) return "neutral";
  if (dpl > DPL_TARGET_HIGH) return "red";
  if (dpl < DPL_TARGET_LOW) return "amber";
  return "green";
}

/** What a dialer figure shows while there are no dialer numbers yet. */
function waitingText(state: DialerReportState): string {
  return state.status === "loading" ? "…" : "—";
}

function waitingWords(state: DialerReportState): string {
  if (state.status === "loading") return "Loading dialer numbers…";
  if (state.status === "not_connected") return "Dialer not connected yet";
  if (state.status === "error") return "Dialer numbers didn't load";
  return "";
}

interface HeadlineStat {
  label: string;
  hint: string;
  /** null: no number to pace (not loaded yet, or not recorded). */
  value: number | null;
  text: string;
  valueTitle?: string;
  target: number;
  pace: Pace;
  sub?: string;
}

function dialerHeadline(dialer: DialerReportState, scale: number, people: number): HeadlineStat[] {
  const target = scaledTarget(scale, people);
  const h = dialer.status === "ready" ? dialer.report.headline : null;
  const tile = (label: string, hint: string, f: Figure | undefined, goal: number, sub: string): HeadlineStat => {
    const value = h ? obs(f) : null;
    return {
      label,
      hint,
      value,
      text: h ? countText(f) : waitingText(dialer),
      valueTitle: h ? nothingTitle(f) : undefined,
      target: goal,
      pace: paceColor(value, goal),
      sub: h ? sub : waitingWords(dialer),
    };
  };
  const peopleDialed = h && h.uniqueDials === 1 ? "person" : "people";
  return [
    tile(
      "Dials",
      "Calls the dialer placed (every call counts)",
      h?.dials,
      target.dials,
      `Calls · ${countText(h?.uniqueDials)} ${peopleDialed} dialed`,
    ),
    tile(
      "Pickups",
      "People reached at least once, each person counted once (the dialer's unique connects). Connect rate = people reached ÷ people dialed.",
      h?.uniqueConnects,
      target.connects,
      `People · connect rate ${fracPct(h?.uniqueConnectRate)} · target ${SETTER_TARGET.pickupPct}%`,
    ),
    tile(
      "Conversations",
      "Calls an agent handled with real talk time (the dialer's definition)",
      h?.conversations,
      target.convos,
      `Calls · ${fracPct(h?.conversationRate)} of calls a person answered`,
    ),
  ];
}

type HeatPalette = {
  dot: string;
  tint: string;
  border: string;
  empty: string;
  steps: Array<{ bg: string; fg: string }>;
  gradient: string;
};

const HEAT_PALETTES: Record<HeatMetric, HeatPalette> = {
  dials: {
    dot: "#38bdf8",
    tint: "rgba(10,132,255,0.22)",
    border: "rgba(10,132,255,0.6)",
    empty: "rgba(255,255,255,0.035)",
    steps: [
      { bg: "#0a1a33", fg: "#cfe0fb" },
      { bg: "#163055", fg: "#eaf2ff" },
      { bg: "#1e4e9b", fg: "#ffffff" },
      { bg: "#2a7ae5", fg: "#ffffff" },
      { bg: "#0a84ff", fg: "#ffffff" },
    ],
    gradient: "linear-gradient(90deg,#0a1a33,#163055,#1e4e9b,#2a7ae5,#0a84ff)",
  },
  bookings: {
    dot: "#34d399",
    tint: "rgba(16,185,129,0.22)",
    border: "rgba(16,185,129,0.6)",
    empty: "rgba(255,255,255,0.035)",
    steps: [
      { bg: "#0b2616", fg: "#bde6ce" },
      { bg: "#0f3f27", fg: "#dff4e7" },
      { bg: "#166a44", fg: "#ffffff" },
      { bg: "#1aa36a", fg: "#ffffff" },
      { bg: "#10b981", fg: "#06211a" },
    ],
    gradient: "linear-gradient(90deg,#0b2616,#0f3f27,#166a44,#1aa36a,#10b981)",
  },
  optIns: {
    dot: "#fbbf24",
    tint: "rgba(245,158,11,0.22)",
    border: "rgba(245,158,11,0.6)",
    empty: "rgba(255,255,255,0.035)",
    steps: [
      { bg: "#2a1a05", fg: "#f7d8a4" },
      { bg: "#4a2a08", fg: "#fde6b6" },
      { bg: "#7a4310", fg: "#ffffff" },
      { bg: "#c07a1e", fg: "#1a0f03" },
      { bg: "#f59e0b", fg: "#1a0f03" },
    ],
    gradient: "linear-gradient(90deg,#2a1a05,#4a2a08,#7a4310,#c07a1e,#f59e0b)",
  },
  showRate: {
    dot: "#fb7185",
    tint: "rgba(244,63,94,0.22)",
    border: "rgba(244,63,94,0.6)",
    empty: "rgba(255,255,255,0.035)",
    steps: [
      { bg: "#2d0f18", fg: "#f5c0cd" },
      { bg: "#4a1626", fg: "#f9d4dd" },
      { bg: "#8a1f3e", fg: "#ffffff" },
      { bg: "#c42a52", fg: "#ffffff" },
      { bg: "#f43f5e", fg: "#200006" },
    ],
    gradient: "linear-gradient(90deg,#2d0f18,#4a1626,#8a1f3e,#c42a52,#f43f5e)",
  },
};

function heatStyle(
  value: number,
  max: number,
  palette: HeatPalette,
): { background: string; color: string } {
  if (!value || !max) return { background: palette.empty, color: "transparent" };
  const t = Math.min(1, value / max);
  const idx = t < 0.2 ? 0 : t < 0.4 ? 1 : t < 0.6 ? 2 : t < 0.8 ? 3 : 4;
  const step = palette.steps[idx]!;
  return { background: step.bg, color: step.fg };
}

export function Reports() {
  const { state } = useCrm();
  const [range, setRange] = useState<RangeKey>("today");
  const [rateKey, setRateKey] = useState<RateKey>("dialsPerHour");
  const [heatMetric, setHeatMetric] = useState<HeatMetric>("dials");
  const [heatSetter, setHeatSetter] = useState<HeatmapSetterKey>("All Setters");
  const { state: dialer, retry } = useDialerReport(range);
  const report = dialer.status === "ready" ? dialer.report : null;
  const now = new Date();
  const dash = buildDashboard(state, range, now);
  const headline = dialerHeadline(dialer, dash.scale, 5);
  const one = scaledTarget(dash.scale, 1);
  const todayName = partsET(now).weekday;
  const rateMeta = RATE_METRICS[rateKey];

  const dpl = report ? ratio(report.headline.dials, report.headline.uniqueDials) : null;
  const dplText = report ? (isObserved(dpl) ? dpl.toFixed(1) : "—") : waitingText(dialer);
  const dplTitle =
    dpl === NOT_OBSERVED ? NOTHING_RECORDED : dpl === null && report ? "Nobody was dialed in this range" : undefined;

  const perHour = perHourFigures(rateKey, dialer, dash.team);
  const rows = leaderboardRows(report?.agents ?? null, dash.setters);
  const unassignedDials =
    report && isObserved(report.unassignedDials) && report.unassignedDials > 0 ? report.unassignedDials : null;
  const noDialerRow = report ? null : waitingWords(dialer);

  return (
    <div className="thin-scroll h-full overflow-auto bg-black">
      <div className="mx-auto max-w-[1200px] px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">Setter Phone Setting Team Reporting</h1>
            <p className="mt-1 text-[13px] text-slate-500">
              {dash.label} · US Eastern · week starts Sunday
            </p>
          </div>
          <div className="inline-flex rounded-lg bg-[#2c2c2e] p-0.5">
            {RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRange(item.id)}
                className={`rounded-md px-3 py-1.5 text-[13px] font-medium ${range === item.id ? "bg-[#636366] text-white" : "text-white/60 hover:text-white"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-3 text-[12px] text-slate-500">
          <Legend color="bg-emerald-500" label="On target" />
          <Legend color="bg-amber-500" label="Within 20%" />
          <Legend color="bg-rose-500" label="Behind" />
          <span>Speed to lead is on target when it is at or under {SETTER_TARGET.speedMin} min.</span>
        </div>
        <DialerStatus state={dialer} onRetry={retry} />
        <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {headline.map((stat) => (
            <HeadlineTile key={stat.label} stat={stat} />
          ))}
          <PerHourTile
            figures={perHour}
            target={rateMeta.target}
            rateKey={rateKey}
            onPick={setRateKey}
          />
        </div>

        <article
          title="Dials per lead: calls ÷ people dialed, from the dialer. Target band keeps pickup rate up and blocks power dialing."
          className="mt-3 flex flex-wrap items-baseline gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3"
        >
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">DPL · {RANGE_LABEL[range]}</span>
          <span
            title={dplTitle}
            className={`text-[26px] font-semibold tabular-nums leading-none ${paceClass(dplPaceOf(obs(dpl)))}`}
          >
            {dplText}
          </span>
          <span className="text-[12px] text-slate-500">Target {DPL_TARGET_LOW.toFixed(1)}–{DPL_TARGET_HIGH.toFixed(1)} dials per lead</span>
          <span className="ml-auto text-[11px] text-slate-500">
            Fixes low pickup from power dialing. A dial past the band is blocked for 5 min; send the Whisperflow text instead.
          </span>
        </article>

        <section className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-100 px-4 py-3 text-[15px] font-semibold">Setter Leaderboard</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1040px] text-left text-[13px]">
              <thead className="text-[11px] uppercase tracking-wide text-slate-500">
                <tr className="text-[10px] text-slate-400">
                  <th />
                  <th colSpan={DIALER_COLUMNS.length} className="px-3 pt-2 font-semibold">
                    <span className="block border-b border-slate-200 pb-1">
                      From the dialer{noDialerRow ? ` · ${noDialerRow}` : ""}
                    </span>
                  </th>
                  <th colSpan={EXAMPLE_COLUMNS.length} className="px-3 pt-2 font-semibold">
                    <span className="flex items-center gap-1.5 border-b border-slate-200 pb-1">
                      <ExampleTag /> Example data
                    </span>
                  </th>
                </tr>
                <tr>
                  {[["Setter", ""] as const, ...DIALER_COLUMNS, ...EXAMPLE_COLUMNS].map(([col, hint]) => (
                    <th key={col} title={hint || undefined} className="px-3 py-2 font-semibold">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, index) => (
                  <tr key={`${row.dialer?.id ?? ""}:${row.name}`} className="border-t border-slate-100">
                    <td
                      className="px-3 py-2 font-medium text-slate-900"
                      title={row.dialer?.idle ? "Idle in this range: no dials, no logged-in time" : undefined}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span className="text-slate-500">{index + 1}.</span>
                        <Avatar name={row.name} size={20} />
                        {row.name}
                      </span>
                    </td>
                    <DialerCells
                      agent={row.dialer}
                      missing={noDialerRow ?? `No dialer agent named ${row.name}`}
                      one={one}
                    />
                    <ExampleCells stats={row.example} one={one} />
                  </tr>
                ))}
                {unassignedDials != null && (
                  <tr
                    className="border-t border-slate-100"
                    title="Dials the dialer could not tie to one agent (a pooled seat, or no agent Ready). With the agent rows they add up to the Dials tile."
                  >
                    <td className="px-3 py-2 text-slate-500">Not tied to an agent</td>
                    <td className="px-3 py-2 tabular-nums text-slate-700">{countText(unassignedDials)}</td>
                    <td colSpan={DIALER_COLUMNS.length - 1 + EXAMPLE_COLUMNS.length} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <div className="mt-4 grid gap-4">
          <HeatmapCard
            dashHeatmaps={dash.heatmaps}
            dialer={dialer}
            range={range}
            metric={heatMetric}
            setterKey={heatSetter}
            onMetricPick={setHeatMetric}
            onSetterPick={setHeatSetter}
            todayName={todayName}
          />
        </div>
      </div>
    </div>
  );
}

const DIALER_COLUMNS = [
  ["Dials", "Calls: the agent's share of the dials"],
  ["Pickups", "People this agent reached, each person once"],
  ["Convos", "Calls the agent handled with real talk time"],
  ["DPL", "Dials per lead: the agent's dials ÷ the people they dialed"],
  ["Dials/hr", "Dials ÷ logged-in hours (the dialer's own figure)"],
  ["Hours", "Logged-in hours"],
  ["Talk", "Talk time"],
] as const;

const EXAMPLE_COLUMNS = [
  ["Sets", "Example data"],
  ["Set rate", "Example data: sets ÷ example pickups"],
  ["Show rate", "Example data"],
  ["Speed", "Example data: speed to lead"],
] as const;

/** The leaderboard's dialer cells for one row (DIALER_COLUMNS, in order). */
function DialerCells({
  agent,
  missing,
  one,
}: {
  agent: DialerAgentRow | null;
  missing: string;
  one: ReturnType<typeof scaledTarget>;
}) {
  if (!agent) {
    return (
      <>
        {DIALER_COLUMNS.map(([col]) => (
          <td key={col} title={missing} className="px-3 py-2 tabular-nums text-slate-400">
            —
          </td>
        ))}
      </>
    );
  }
  const dpl = ratio(agent.agentDials, agent.uniqueDials);
  const perHour = agent.agentDialsPerHour;
  const hours = agent.loggedInSecs;
  const talk = agent.talkSecs;
  return (
    <>
      <Num n={obs(agent.agentDials)} target={one.dials} text={countText(agent.agentDials)} title={nothingTitle(agent.agentDials)} />
      <Num
        n={obs(agent.uniqueConnects)}
        target={one.connects}
        text={countText(agent.uniqueConnects)}
        title={nothingTitle(agent.uniqueConnects)}
      />
      <Num
        n={obs(agent.conversations)}
        target={one.convos}
        text={countText(agent.conversations)}
        title={nothingTitle(agent.conversations)}
      />
      <td
        title={nothingTitle(dpl)}
        className={`px-3 py-2 tabular-nums font-medium ${paceClass(dplPaceOf(obs(dpl)))}`}
      >
        {isObserved(dpl) ? dpl.toFixed(1) : "—"}
      </td>
      <Num
        n={obs(perHour)}
        target={SETTER_TARGET.dialsPerHour}
        text={isObserved(perHour) ? perHour.toFixed(1) : "—"}
        title={agent.idle ? "No logged-in time in this range" : nothingTitle(perHour)}
      />
      <td title={nothingTitle(hours)} className="px-3 py-2 tabular-nums text-slate-700">
        {isObserved(hours) ? `${(hours / 3600).toFixed(1)}h` : "—"}
      </td>
      <Num n={obs(talk)} target={one.talkSec} text={isObserved(talk) ? formatTalk(talk) : "—"} title={nothingTitle(talk)} />
    </>
  );
}

/** The leaderboard's example-data cells for one row (EXAMPLE_COLUMNS, in order). */
function ExampleCells({ stats, one }: { stats: SetterStats | null; one: ReturnType<typeof scaledTarget> }) {
  if (!stats) {
    return (
      <>
        {EXAMPLE_COLUMNS.map(([col]) => (
          <td key={col} title="No example data for this name" className="px-3 py-2 tabular-nums text-slate-400">
            —
          </td>
        ))}
      </>
    );
  }
  return (
    <>
      <Num n={stats.sets} target={one.sets} text={String(stats.sets)} />
      <Num n={stats.setRatePct} target={one.setRatePct} text={formatPct(stats.setRatePct)} />
      <Num n={stats.showRatePct} target={one.showRatePct} text={formatPct(stats.showRatePct)} />
      <Num n={stats.speedMin} target={one.speedMin} lower text={formatSpeed(stats.speedMin)} />
    </>
  );
}

interface PerHourFigures {
  value: number | null;
  text: string;
  valueTitle?: string;
  footer: string;
  hint: string;
  example: boolean;
}

function perHourFigures(rateKey: RateKey, dialer: DialerReportState, team: SetterStats): PerHourFigures {
  if (rateKey === "dialsPerHour") {
    const hint = "Agents' dials ÷ their logged-in hours, from the dialer.";
    if (dialer.status !== "ready") {
      return { value: null, text: waitingText(dialer), footer: waitingWords(dialer), hint, example: false };
    }
    const agents = dialer.report.agents;
    const value = teamDialsPerHour(agents);
    const secs = sumFigures(agents.map((a) => a.loggedInSecs));
    return {
      value: obs(value),
      text: isObserved(value) ? value.toFixed(1) : "—",
      valueTitle: value === null ? "No logged-in time in this range" : nothingTitle(value),
      footer: isObserved(secs) ? `${(secs / 3600).toFixed(1)}h logged in` : "Logged-in time —",
      hint,
      example: false,
    };
  }
  const value = team[rateKey];
  return {
    value,
    text: value == null ? "—" : value.toFixed(1),
    footer: team.dialerHours > 0 ? `${team.dialerHours.toFixed(1)}h dialed today` : "No dialer time today",
    hint: `${RATE_METRICS[rateKey].hint} Example data.`,
    example: true,
  };
}

/** Where the dialer numbers stand, and which parts of the page are example data. */
function DialerStatus({ state, onRetry }: { state: DialerReportState; onRetry: () => void }) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[12px] text-slate-500">
      <span className="inline-flex flex-wrap items-center gap-1.5">
        {state.status === "loading" && (
          <>
            <span className="h-2 w-2 animate-pulse rounded-full bg-slate-400" />
            Loading dialer numbers…
          </>
        )}
        {state.status === "ready" && <ReadyLine report={state.report} />}
        {state.status === "not_connected" && (
          <span title={state.message} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-amber-500" />
            Dialer not connected yet. Dials, pickups, conversations and hourly dials show here once it is.
          </span>
        )}
        {state.status === "error" && (
          <>
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            <span className="text-rose-700">{state.message}</span>
            <button type="button" onClick={onRetry} className="font-medium text-slate-700 underline hover:text-slate-900">
              Try again
            </button>
          </>
        )}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <ExampleTag /> Sets, show rate, speed to lead, bookings and opt-ins are example data.
      </span>
    </div>
  );
}

function ReadyLine({ report }: { report: DialerReport }) {
  const w = report.window;
  const updated = report.generatedAt
    ? new Date(report.generatedAt).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        ...(w ? { timeZone: w.timezone } : {}),
      })
    : null;
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <span className="h-2 w-2 rounded-full bg-emerald-500" />
      <span>
        Live from the dialer
        {w ? ` · ${dayRangeLabel(w.startDay, w.endDay)} · ${zoneLabel(w.timezone)}` : ""}
        {report.range === "wtd" ? " · dialer weeks start Monday" : ""}
        {updated ? ` · updated ${updated}` : ""}
      </span>
      {report.caveats.length > 0 && (
        <span title={report.caveats.join("\n")} className="text-amber-700">
          · {report.caveats.length} gap{report.caveats.length === 1 ? "" : "s"} in the dialer's data
        </span>
      )}
    </span>
  );
}

function dayLabel(day: string): string {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function dayRangeLabel(startDay: string, endDay: string): string {
  return startDay === endDay ? dayLabel(startDay) : `${dayLabel(startDay)} – ${dayLabel(endDay)}`;
}

function zoneLabel(timezone: string): string {
  return timezone === "America/New_York" ? "US Eastern" : timezone;
}

function ExampleTag() {
  return (
    <span
      title="Example data, not from the dialer"
      className="inline-flex items-center rounded border border-slate-200 px-1 py-px text-[9px] font-semibold uppercase leading-none tracking-wide text-slate-400"
    >
      Example
    </span>
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${color}`} />
      {label}
    </span>
  );
}

function Num({
  n,
  target,
  text,
  lower = false,
  title,
}: {
  n: number | null;
  target: number;
  text: string;
  lower?: boolean;
  title?: string;
}) {
  return (
    <td title={title} className={`px-3 py-2 tabular-nums font-medium ${paceClass(paceColor(n, target, lower))}`}>
      {text}
    </td>
  );
}

function paceBarColor(pace: Pace): string {
  if (pace === "green") return "#10b981";
  if (pace === "amber") return "#f59e0b";
  if (pace === "red") return "#f43f5e";
  return "#64748b";
}

/** Pickups per hour is left out: the dialer has no per-hour figure for people reached. */
const RATE_OPTIONS: RateKey[] = ["dialsPerHour", "bookingsPerHour"];

/** Pickup Rate is left out: the dialer's hourly rows carry no connect figure. */
type HeatMetric = "dials" | "bookings" | "optIns" | "showRate";
const HEAT_METRIC_LABEL: Record<
  HeatMetric,
  { title: string; nounMore: string; cellUnit: "count" | "percent"; subtitle: string }
> = {
  dials: {
    title: "Dials",
    nounMore: "dials",
    cellUnit: "count",
    subtitle: "Dials by hour of day · darker = more",
  },
  bookings: {
    title: "Bookings",
    nounMore: "bookings",
    cellUnit: "count",
    subtitle: "Bookings per hour · darker = more",
  },
  optIns: {
    title: "Opt-Ins",
    nounMore: "opt-ins",
    cellUnit: "count",
    subtitle: "Opt-ins per hour · brighter = more",
  },
  showRate: {
    title: "Show Rate",
    nounMore: "show rate",
    cellUnit: "percent",
    subtitle: "Show rate by hour · brighter = higher",
  },
};
const HEAT_METRIC_ORDER: HeatMetric[] = ["dials", "bookings", "optIns", "showRate"];
const HEAT_GRID_KEY: Record<Exclude<HeatMetric, "dials">, "bookings" | "optIns" | "showRate"> = {
  bookings: "bookings",
  optIns: "optIns",
  showRate: "showRate",
};

/** A grid of cells: one row per label, one column per HOURS entry. Not recorded = null. */
interface HeatGrid {
  rows: { label: string; highlight: boolean; cells: (number | null)[]; tips: string[] }[];
  max: number;
}

function exampleGrid(map: import("../lib/metrics").WeeklyHeatmap, metric: Exclude<HeatMetric, "dials">, todayName: string): HeatGrid {
  const key = HEAT_GRID_KEY[metric];
  const meta = HEAT_METRIC_LABEL[metric];
  const isPct = meta.cellUnit === "percent";
  return {
    max: heatmapMax(map, key),
    rows: DAYS.map((day, r) => {
      const cells = map[key][r]!;
      return {
        label: day,
        highlight: day === todayName,
        cells,
        tips: cells.map(
          (value, c) => `${day} ${HOURS[c]} ET · ${isPct ? `${value}%` : value} ${meta.nounMore} · example data`,
        ),
      };
    }),
  };
}

function dialerGrid(dialer: DialerReportState, range: RangeKey): { grid: HeatGrid; outside: number } {
  const label = RANGE_LABEL[range];
  if (dialer.status !== "ready") {
    const tip = waitingWords(dialer);
    return {
      grid: { max: 0, rows: [{ label, highlight: true, cells: HOURS.map(() => 0), tips: HOURS.map(() => tip) }] },
      outside: 0,
    };
  }
  const { byHour, window } = dialer.report;
  const zone = window ? zoneLabel(window.timezone) : "";
  const cells = HOURS.map((_, c) => obs(byHour[FIRST_HOUR + c]));
  const outside = byHour.reduce<number>(
    (sum, f, hour) => (hour < FIRST_HOUR || hour >= FIRST_HOUR + HOURS.length) && isObserved(f) ? sum + f : sum,
    0,
  );
  return {
    grid: {
      max: Math.max(0, ...cells.map((v) => v ?? 0)),
      rows: [
        {
          label,
          highlight: true,
          cells,
          tips: cells.map((v, c) => `${HOURS[c]} ${zone} · ${v == null ? NOTHING_RECORDED.toLowerCase() : `${v} dials`}`),
        },
      ],
    },
    outside,
  };
}

function HeatmapCard({
  dashHeatmaps,
  dialer,
  range,
  metric,
  setterKey,
  onMetricPick,
  onSetterPick,
  todayName,
}: {
  dashHeatmaps: Record<string, import("../lib/metrics").WeeklyHeatmap>;
  dialer: DialerReportState;
  range: RangeKey;
  metric: HeatMetric;
  setterKey: HeatmapSetterKey;
  onMetricPick: (m: HeatMetric) => void;
  onSetterPick: (k: HeatmapSetterKey) => void;
  todayName: string;
}) {
  const setterOptions = useMemo<HeatmapSetterKey[]>(
    () => ["All Setters", ...SETTERS],
    [],
  );
  const activeHeatmap = dashHeatmaps[setterKey] ?? dashHeatmaps["All Setters"]!;
  const isDials = metric === "dials";
  const { grid, outside } = isDials
    ? dialerGrid(dialer, range)
    : { grid: exampleGrid(activeHeatmap, metric, todayName), outside: 0 };
  const meta = HEAT_METRIC_LABEL[metric];
  const palette = HEAT_PALETTES[metric];
  const report = dialer.status === "ready" ? dialer.report : null;
  const zone = isDials && report?.window ? zoneLabel(report.window.timezone) : "US Eastern";
  const subtitle = isDials
    ? report
      ? `${meta.subtitle} · ${report.window ? dayRangeLabel(report.window.startDay, report.window.endDay) : RANGE_LABEL[range]} · whole team`
      : `${meta.subtitle} · ${waitingWords(dialer)}`
    : meta.subtitle;

  const best = useMemo(() => {
    let bestRow = -1;
    let bestCol = -1;
    let bestValue = 0;
    grid.rows.forEach((row, r) => {
      row.cells.forEach((value, c) => {
        if ((value ?? 0) > bestValue) {
          bestValue = value!;
          bestRow = r;
          bestCol = c;
        }
      });
    });
    return { row: bestRow, col: bestCol, value: bestValue };
  }, [grid]);

  const activeIdx = HEAT_METRIC_ORDER.indexOf(metric);
  const isPct = meta.cellUnit === "percent";
  const max = grid.max;
  const maxLabel = max > 0 ? (isPct ? `${max}%` : String(max)) : "—";
  const minLabel = isPct ? "0%" : "0";

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-baseline gap-2">
            <h2 className="text-[16px] font-semibold tracking-tight text-white">Hourly Heatmap</h2>
            <span className="text-[11px] font-medium uppercase tracking-wide text-white/40">
              {zone}
            </span>
            {!isDials && <ExampleTag />}
          </div>
          <p className="mt-0.5 text-[12px] text-white/50">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <MetricSegmented
            metric={metric}
            activeIdx={activeIdx}
            palette={palette}
            onPick={onMetricPick}
          />
          {isDials ? (
            <span
              title="The dialer gives hourly dials for the whole team only"
              className="inline-flex h-8 items-center rounded-full border border-white/10 bg-white/[0.04] px-3 text-[12px] font-medium text-white/50"
            >
              All agents
            </span>
          ) : (
            <SetterPickerPill
              value={setterKey}
              options={setterOptions}
              onPick={onSetterPick}
            />
          )}
        </div>
      </div>

      <div className="mt-4">
        <div className="flex gap-1 pl-[46px] pr-0">
          {HOURS.map((hour) => (
            <span
              key={hour}
              className="flex-1 text-center text-[10px] font-medium uppercase tracking-wide text-white/40"
            >
              {hour}
            </span>
          ))}
        </div>
        <div className="mt-1.5 flex flex-col gap-1">
          {grid.rows.map((row, r) => (
            <div
              key={row.label}
              className={`flex items-center gap-1 rounded-md ${
                row.highlight ? "bg-white/[0.045]" : ""
              }`}
            >
              <span
                className={`w-[46px] shrink-0 pl-1 text-[11px] ${
                  row.highlight
                    ? "font-semibold text-white"
                    : "font-medium text-white/40"
                }`}
              >
                {row.label}
              </span>
              <div className="flex flex-1 gap-1">
                {row.cells.map((value, col) => {
                  const recorded = value != null;
                  const style = heatStyle(value ?? 0, max, palette);
                  const display = !recorded
                    ? "—"
                    : isPct
                      ? value
                        ? `${value}%`
                        : ""
                      : value || "";
                  const isBest =
                    best.row === r && best.col === col && best.value > 0;
                  return (
                    <span
                      key={`${row.label}-${col}`}
                      title={row.tips[col]}
                      className="relative flex h-[30px] flex-1 items-center justify-center rounded-md text-[11px] font-medium tabular-nums transition duration-150 hover:brightness-125"
                      style={{
                        background: style.background,
                        color: recorded ? style.color : "rgba(255,255,255,0.35)",
                        ...(isBest
                          ? { boxShadow: "inset 0 0 0 1.5px rgba(255,255,255,0.85)" }
                          : null),
                      }}
                    >
                      {display}
                    </span>
                  );
                })}
              </div>
            </div>
          ))}
        </div>

        <div className="mt-3 flex items-center justify-end gap-2 text-[10px] text-white/45">
          {outside > 0 && (
            <span className="mr-auto">
              +{outside} {outside === 1 ? "dial" : "dials"} outside 8a–7p
            </span>
          )}
          <span className="tabular-nums">{minLabel}</span>
          <span
            className="block h-1.5 w-[120px] rounded-full ring-1 ring-inset ring-white/10"
            style={{ background: palette.gradient }}
            aria-hidden
          />
          <span className="tabular-nums">{maxLabel}</span>
        </div>
      </div>
    </section>
  );
}

function MetricSegmented({
  metric,
  activeIdx,
  palette,
  onPick,
}: {
  metric: HeatMetric;
  activeIdx: number;
  palette: HeatPalette;
  onPick: (m: HeatMetric) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Heatmap metric"
      className="relative inline-flex h-8 items-center rounded-full border border-white/10 bg-white/[0.04] p-0.5"
    >
      <span
        className="pointer-events-none absolute top-0.5 bottom-0.5 rounded-full transition-[left] duration-200 ease-out"
        style={{
          width: `calc((100% - 4px) / ${HEAT_METRIC_ORDER.length})`,
          left: `calc(2px + ${activeIdx} * ((100% - 4px) / ${HEAT_METRIC_ORDER.length}))`,
          background: palette.tint,
          boxShadow: `inset 0 0 0 1px ${palette.border}`,
        }}
        aria-hidden
      />
      {HEAT_METRIC_ORDER.map((m) => {
        const p = HEAT_PALETTES[m];
        const active = metric === m;
        return (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onPick(m)}
            className="relative z-10 flex h-7 min-w-[92px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[12px] font-semibold transition-colors"
            style={{ color: active ? "#ffffff" : "rgba(226,232,240,0.55)" }}
          >
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{
                background: p.dot,
                boxShadow: "0 0 0 1px rgba(0,0,0,0.35), inset 0 0 0 0.5px rgba(255,255,255,0.35)",
              }}
              aria-hidden
            />
            {HEAT_METRIC_LABEL[m].title}
          </button>
        );
      })}
    </div>
  );
}

function SetterPickerPill({
  value,
  options,
  onPick,
}: {
  value: HeatmapSetterKey;
  options: readonly HeatmapSetterKey[];
  onPick: (v: HeatmapSetterKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 text-[12px] font-medium text-white/80 transition hover:bg-white/[0.08] hover:text-white"
      >
        {value}
        <ChevronDown size={12} />
      </button>
      {open && (
        <div
          role="listbox"
          className="glass-menu absolute right-0 top-full z-20 mt-1 min-w-[180px] rounded-xl py-1.5"
        >
          {options.map((opt) => {
            const isSelected = opt === value;
            return (
              <button
                key={opt}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => {
                  onPick(opt);
                  setOpen(false);
                }}
                className={`flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] transition ${
                  isSelected
                    ? "bg-white/[0.08] text-white"
                    : "text-slate-200 hover:bg-white/[0.06] hover:text-white"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{opt}</span>
                {isSelected && <Check size={14} className="text-sky-300" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function PerHourTile({
  figures,
  target,
  rateKey,
  onPick,
}: {
  figures: PerHourFigures;
  target: number;
  rateKey: RateKey;
  onPick: (key: RateKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const meta = RATE_METRICS[rateKey];
  const value = figures.value;
  const pace: Pace =
    value == null
      ? "neutral"
      : value >= target * 0.95
        ? "green"
        : value >= target * 0.75
          ? "amber"
          : "red";
  const pct = target > 0 && value != null ? Math.min(100, Math.round((value / target) * 100)) : 0;
  const barColor = paceBarColor(pace);
  return (
    <article
      title={figures.hint}
      className="relative overflow-hidden rounded-xl border border-slate-200 bg-white px-4 py-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div ref={ref} className="relative">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wide text-slate-600 hover:bg-slate-200"
            aria-haspopup="listbox"
            aria-expanded={open}
          >
            {meta.label}
            <ChevronDown size={12} />
          </button>
          {open && (
            <div
              role="listbox"
              className="glass-menu absolute left-0 top-full z-20 mt-1 min-w-[200px] rounded-xl py-1.5"
            >
              {RATE_OPTIONS.map((opt) => {
                const isSelected = opt === rateKey;
                return (
                  <button
                    key={opt}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onPick(opt);
                      setOpen(false);
                    }}
                    className={`flex w-full items-center gap-2 px-3 py-2 text-left text-[13px] transition ${
                      isSelected
                        ? "bg-white/[0.08] text-white"
                        : "text-slate-200 hover:bg-white/[0.06] hover:text-white"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate">{RATE_METRICS[opt].label}</span>
                    {isSelected && <Check size={14} className="text-sky-300" />}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <span className="text-[11px] tabular-nums text-slate-400">Target {fmtNum(target)}</span>
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span
          title={figures.valueTitle}
          className={`text-[32px] font-semibold tabular-nums leading-none ${paceClass(pace)}`}
        >
          {figures.text}
        </span>
        <span className="text-[12px] tabular-nums text-slate-400">/ {fmtNum(target)}</span>
        <span className="ml-auto text-[11px] tabular-nums text-slate-400">{pct}%</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{ width: `${pct}%`, background: barColor }}
        />
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[11px] text-slate-500">
        {figures.footer}
        {figures.example && <ExampleTag />}
      </p>
    </article>
  );
}

function HeadlineTile({ stat }: { stat: HeadlineStat }) {
  const target = Math.max(stat.target, 0);
  const pct = target > 0 && stat.value != null ? Math.min(100, Math.round((stat.value / target) * 100)) : 0;
  const barColor = paceBarColor(stat.pace);
  return (
    <article
      title={stat.hint}
      className="relative overflow-hidden rounded-xl border border-slate-200 bg-white px-4 py-4"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          {stat.label}
        </span>
        <span className="text-[11px] tabular-nums text-slate-400">
          Target {fmtNum(target)}
        </span>
      </div>
      <div className="mt-1 flex items-baseline gap-2">
        <span
          title={stat.valueTitle}
          className={`text-[32px] font-semibold tabular-nums leading-none ${paceClass(stat.pace)}`}
        >
          {stat.text}
        </span>
        <span className="text-[12px] tabular-nums text-slate-400">/ {fmtNum(target)}</span>
        <span className="ml-auto text-[11px] tabular-nums text-slate-400">{pct}%</span>
      </div>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full transition-[width] duration-300"
          style={{ width: `${pct}%`, background: barColor }}
        />
      </div>
      {stat.sub && <p className="mt-2 text-[11px] text-slate-500">{stat.sub}</p>}
    </article>
  );
}

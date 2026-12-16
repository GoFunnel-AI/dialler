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
  CONVO_MIN_SECONDS,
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
import { DPL_TARGET_HIGH, DPL_TARGET_LOW, useCrm } from "../state/CrmContext";
import { SETTERS } from "../data/seed";
import { Avatar, useDismiss } from "./ui";

const RANGES: { id: RangeKey; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "wtd", label: "WTD" },
  { id: "mtd", label: "MTD" },
];

const HOURS = ["8a", "9a", "10a", "11a", "12p", "1p", "2p", "3p", "4p", "5p", "6p", "7p"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function fmtNum(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function paceClass(pace: Pace, strong = false): string {
  if (pace === "green") return strong ? "border-emerald-500 text-emerald-700" : "text-emerald-700";
  if (pace === "amber") return strong ? "border-amber-500 text-amber-700" : "text-amber-700";
  if (pace === "red") return strong ? "border-rose-500 text-rose-700" : "text-rose-700";
  return strong ? "border-slate-200 text-slate-900" : "text-slate-700";
}

interface HeadlineStat {
  label: string;
  hint: string;
  value: number;
  target: number;
  pace: Pace;
  sub?: string;
}

function headlineStats(stats: SetterStats, scale: number, people: number): HeadlineStat[] {
  const target = scaledTarget(scale, people);
  const pickupPct = stats.pickupPct == null ? null : Math.round(stats.pickupPct);
  const convoPickupPct =
    stats.connects === 0 ? null : Math.round((stats.convos / stats.connects) * 100);
  return [
    {
      label: "Dials",
      hint: "Outbound setter calls",
      value: stats.dials,
      target: target.dials,
      pace: paceColor(stats.dials, target.dials),
    },
    {
      label: "Pickups",
      hint: "Answered calls",
      value: stats.connects,
      target: target.connects,
      pace: paceColor(stats.connects, target.connects),
      sub: pickupPct == null ? "Pickup rate —" : `Pickup rate ${pickupPct}% · target ${SETTER_TARGET.pickupPct}%`,
    },
    {
      label: "Conversations (4m+)",
      hint: `Pickups that lasted ${Math.round(CONVO_MIN_SECONDS / 60)} minutes or more`,
      value: stats.convos,
      target: target.convos,
      pace: paceColor(stats.convos, target.convos),
      sub: convoPickupPct == null ? "% of pickups —" : `${convoPickupPct}% of pickups`,
    },
  ];
}

type HeatPalette = {
  empty: string;
  emptyText: string;
  steps: Array<{ bg: string; fg: string }>;
};

const HEAT_PALETTES: Record<"dials" | "bookings" | "pickups", HeatPalette> = {
  dials: {
    empty: "#2c2c2e",
    emptyText: "transparent",
    steps: [
      { bg: "#1c3d66", fg: "#d6e8ff" },
      { bg: "#0a84ff", fg: "#fff" },
      { bg: "#409cff", fg: "#fff" },
      { bg: "#64d2ff", fg: "#041018" },
    ],
  },
  bookings: {
    empty: "#2c2c2e",
    emptyText: "transparent",
    steps: [
      { bg: "#0f4b32", fg: "#c4f5de" },
      { bg: "#10b981", fg: "#04140b" },
      { bg: "#34d399", fg: "#04140b" },
      { bg: "#6ee7b7", fg: "#04140b" },
    ],
  },
  pickups: {
    empty: "#2c2c2e",
    emptyText: "transparent",
    steps: [
      { bg: "#3a2b5a", fg: "#e9ddff" },
      { bg: "#8b5cf6", fg: "#fff" },
      { bg: "#a78bfa", fg: "#1a0d3f" },
      { bg: "#d8b4fe", fg: "#1a0d3f" },
    ],
  },
};

function heatStyle(
  value: number,
  max: number,
  palette: HeatPalette,
): { background: string; color: string } {
  if (!value || !max) return { background: palette.empty, color: palette.emptyText };
  const t = value / max;
  const idx = t < 0.25 ? 0 : t < 0.5 ? 1 : t < 0.75 ? 2 : 3;
  const step = palette.steps[idx]!;
  return { background: step.bg, color: step.fg };
}

interface SetterExtras {
  outbound: number;
  triage: number;
  dpl: number;
  hoursWorked: number;
}

export function Reports() {
  const { state } = useCrm();
  const [range, setRange] = useState<RangeKey>("today");
  const [rateKey, setRateKey] = useState<RateKey>("dialsPerHour");
  const [heatMetric, setHeatMetric] = useState<"dials" | "pickups" | "bookings">("dials");
  const [heatSetter, setHeatSetter] = useState<HeatmapSetterKey>("All Setters");
  const now = new Date();
  const dash = buildDashboard(state, range, now);
  const headline = headlineStats(dash.team, dash.scale, 5);
  const one = scaledTarget(dash.scale, 1);
  const todayName = partsET(now).weekday;
  const rateMeta = RATE_METRICS[rateKey];
  const teamRate = dash.team[rateKey];

  const extras = useMemo<Record<string, SetterExtras>>(() => {
    const todayCivil = partsET(now);
    const dayKey = (iso: string) => {
      const p = partsET(new Date(iso));
      return `${p.y}-${p.m}-${p.d}`;
    };
    const today = `${todayCivil.y}-${todayCivil.m}-${todayCivil.d}`;
    const out: Record<string, SetterExtras> = {};
    for (const setter of SETTERS) {
      const calls = state.activities.filter(
        (activity) => activity.kind === "call" && activity.user === setter && dayKey(activity.at) === today,
      );
      const outbound = calls.filter((activity) => activity.mode !== "triage").length;
      const triage = calls.filter((activity) => activity.mode === "triage").length;
      const uniqueLeads = new Set(calls.map((c) => c.leadId)).size;
      const dpl = uniqueLeads === 0 ? 0 : calls.length / uniqueLeads;
      const hoursSet = new Set(calls.map((c) => partsET(new Date(c.at)).hour));
      const hoursWorked = hoursSet.size;
      out[setter] = {
        outbound,
        triage,
        dpl,
        hoursWorked,
      };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activities]);

  const teamDpl = (() => {
    const todayCivil = partsET(now);
    const today = `${todayCivil.y}-${todayCivil.m}-${todayCivil.d}`;
    const calls = state.activities.filter((activity) => {
      if (activity.kind !== "call") return false;
      const p = partsET(new Date(activity.at));
      return `${p.y}-${p.m}-${p.d}` === today;
    });
    const uniqueLeads = new Set(calls.map((c) => c.leadId)).size;
    return uniqueLeads === 0 ? 0 : calls.length / uniqueLeads;
  })();
  const dplPace: Pace =
    teamDpl === 0
      ? "neutral"
      : teamDpl > DPL_TARGET_HIGH
        ? "red"
        : teamDpl < DPL_TARGET_LOW
          ? "amber"
          : "green";

  return (
    <div className="thin-scroll h-full overflow-auto bg-black">
      <div className="mx-auto max-w-[1200px] px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">Setter Power Dialing</h1>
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
        <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          {headline.map((stat) => (
            <HeadlineTile key={stat.label} stat={stat} />
          ))}
          <PerHourTile
            value={teamRate}
            target={rateMeta.target}
            dialerHours={dash.team.dialerHours}
            rateKey={rateKey}
            onPick={setRateKey}
          />
        </div>

        <article
          title="Dials per lead. Target band keeps pickup rate up and blocks power dialing."
          className="mt-3 flex flex-wrap items-baseline gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3"
        >
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">DPL · Today</span>
          <span className={`text-[26px] font-semibold tabular-nums leading-none ${paceClass(dplPace)}`}>
            {teamDpl.toFixed(1)}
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
                <tr>
                  {[
                    "Setter",
                    "Outbound",
                    "Triage",
                    "Pickups",
                    "Pickup %",
                    "Conv 4m+",
                    "Sets",
                    "DPL",
                    rateMeta.short,
                    "Set rate",
                    "Show rate",
                    "Hours",
                    "Speed",
                    "Talk",
                  ].map((col) => (
                    <th key={col} className="px-3 py-2 font-semibold">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dash.setters.map((row, index) => {
                  const extra = extras[row.setter] ?? { outbound: 0, triage: 0, dpl: 0, hoursWorked: 0 };
                  const dplPaceRow: Pace =
                    extra.dpl === 0
                      ? "neutral"
                      : extra.dpl > DPL_TARGET_HIGH
                        ? "red"
                        : extra.dpl < DPL_TARGET_LOW
                          ? "amber"
                          : "green";
                  return (
                    <tr key={row.setter} className="border-t border-slate-100">
                      <td className="px-3 py-2 font-medium text-slate-900">
                        <span className="inline-flex items-center gap-2">
                          <span className="text-slate-500">{index + 1}.</span>
                          <Avatar name={row.setter} size={20} />
                          {row.setter}
                        </span>
                      </td>
                      <Num n={extra.outbound} target={one.dials * 0.7} text={String(extra.outbound)} />
                      <Num n={extra.triage} target={one.dials * 0.3} text={String(extra.triage)} />
                      <Num n={row.connects} target={one.connects} text={String(row.connects)} />
                      <Num n={row.pickupPct} target={one.pickupPct} text={formatPct(row.pickupPct)} />
                      <Num n={row.convos} target={one.convos} text={String(row.convos)} />
                      <Num n={row.sets} target={one.sets} text={String(row.sets)} />
                      <td className={`px-3 py-2 tabular-nums font-medium ${paceClass(dplPaceRow)}`}>
                        {extra.dpl.toFixed(1)}
                      </td>
                      <Num
                        n={row[rateKey]}
                        target={rateMeta.target}
                        text={row[rateKey] == null ? "—" : (row[rateKey] as number).toFixed(1)}
                      />
                      <Num n={row.setRatePct} target={one.setRatePct} text={formatPct(row.setRatePct)} />
                      <Num n={row.showRatePct} target={one.showRatePct} text={formatPct(row.showRatePct)} />
                      <td className="px-3 py-2 tabular-nums text-slate-700">{extra.hoursWorked}h</td>
                      <Num n={row.speedMin} target={one.speedMin} lower text={formatSpeed(row.speedMin)} />
                      <Num n={row.talkSec} target={one.talkSec} text={formatTalk(row.talkSec)} />
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <div className="mt-4 grid gap-4">
          <HeatmapCard
            dashHeatmaps={dash.heatmaps}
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

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${color}`} />
      {label}
    </span>
  );
}

function Num({ n, target, text, lower = false }: { n: number | null; target: number; text: string; lower?: boolean }) {
  return <td className={`px-3 py-2 tabular-nums font-medium ${paceClass(paceColor(n, target, lower))}`}>{text}</td>;
}

function paceBarColor(pace: Pace): string {
  if (pace === "green") return "#10b981";
  if (pace === "amber") return "#f59e0b";
  if (pace === "red") return "#f43f5e";
  return "#64748b";
}

const RATE_OPTIONS: RateKey[] = ["dialsPerHour", "pickupsPerHour", "bookingsPerHour"];

type HeatMetric = "dials" | "bookings" | "pickups";
const HEAT_METRIC_LABEL: Record<
  HeatMetric,
  { title: string; nounMore: string; cellUnit: "count" | "percent" }
> = {
  dials: { title: "Dials", nounMore: "dials", cellUnit: "count" },
  bookings: { title: "Bookings", nounMore: "bookings", cellUnit: "count" },
  pickups: { title: "Pickups", nounMore: "a higher pickup rate", cellUnit: "percent" },
};
const HEAT_METRIC_ORDER: HeatMetric[] = ["dials", "bookings", "pickups"];
const HEAT_GRID_KEY: Record<HeatMetric, "dials" | "bookings" | "pickupRate"> = {
  dials: "dials",
  bookings: "bookings",
  pickups: "pickupRate",
};

function GlassSelect<T extends string>({
  value,
  label,
  options,
  onPick,
  renderOption,
  minMenuWidth = 200,
}: {
  value: T;
  label: string;
  options: readonly T[];
  onPick: (v: T) => void;
  renderOption?: (v: T) => string;
  minMenuWidth?: number;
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
        className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-2.5 py-1 text-[11px] font-medium text-slate-200 transition hover:bg-white/[0.1]"
      >
        {label}
        <ChevronDown size={12} />
      </button>
      {open && (
        <div
          role="listbox"
          className="glass-menu absolute right-0 top-full z-20 mt-1 rounded-xl py-1.5"
          style={{ minWidth: minMenuWidth }}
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
                <span className="min-w-0 flex-1 truncate">{renderOption ? renderOption(opt) : opt}</span>
                {isSelected && <Check size={14} className="text-sky-300" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HeatmapCard({
  dashHeatmaps,
  metric,
  setterKey,
  onMetricPick,
  onSetterPick,
  todayName,
}: {
  dashHeatmaps: Record<string, import("../lib/metrics").WeeklyHeatmap>;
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
  const gridKey = HEAT_GRID_KEY[metric];
  const grid = activeHeatmap[gridKey];
  const max = heatmapMax(activeHeatmap, gridKey);
  const meta = HEAT_METRIC_LABEL[metric];
  const palette = HEAT_PALETTES[metric];
  const scopeLabel = setterKey === "All Setters" ? "Team" : setterKey;
  const subtitleTail =
    meta.cellUnit === "percent"
      ? `Darker cells had ${meta.nounMore}.`
      : `Darker cells had more ${meta.nounMore}.`;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2
            role="tablist"
            aria-label="Heatmap metric"
            className="flex flex-wrap items-baseline gap-2 text-[22px] font-semibold leading-tight tracking-tight"
          >
            {HEAT_METRIC_ORDER.map((m, i) => (
              <span key={m} className="flex items-baseline gap-2">
                {i > 0 && <span className="text-slate-300">|</span>}
                <button
                  type="button"
                  role="tab"
                  aria-selected={metric === m}
                  onClick={() => onMetricPick(m)}
                  className={`transition ${
                    metric === m
                      ? "text-slate-900 underline decoration-2 underline-offset-[6px]"
                      : "text-slate-400 hover:text-slate-600"
                  }`}
                >
                  {HEAT_METRIC_LABEL[m].title}
                </button>
              </span>
            ))}
            <span className="ml-1 text-[13px] font-normal text-slate-500">· US Eastern</span>
          </h2>
          <p className="mt-1 text-[12px] text-slate-500">
            {scopeLabel}. Hours from 8a to 7p. {subtitleTail}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <GlassSelect<HeatmapSetterKey>
            value={setterKey}
            label={setterKey}
            options={setterOptions}
            onPick={onSetterPick}
            minMenuWidth={200}
          />
        </div>
      </div>
      <div
        className="mt-3 grid items-center gap-1"
        style={{ gridTemplateColumns: "36px repeat(12, minmax(0, 1fr))" }}
      >
        <span />
        {HOURS.map((hour) => (
          <span key={hour} className="text-center text-[10px] text-slate-400">
            {hour}
          </span>
        ))}
        {DAYS.map((day, row) => (
          <div key={day} className="contents">
            <span
              className={`text-[11px] ${day === todayName ? "font-semibold text-slate-900" : "text-slate-400"}`}
            >
              {day}
            </span>
            {grid[row]!.map((value, col) => {
              const style = heatStyle(value, max, palette);
              const isPct = meta.cellUnit === "percent";
              const display = isPct ? (value ? `${value}%` : "") : value || "";
              const tipValue = isPct ? `${value}% pickup rate` : `${value} ${meta.nounMore}`;
              return (
                <span
                  key={`${day}-${col}`}
                  title={`${day} ${HOURS[col]}: ${tipValue}`}
                  className="flex h-7 items-center justify-center rounded text-[10px] tabular-nums"
                  style={style}
                >
                  {display}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

function PerHourTile({
  value,
  target,
  dialerHours,
  rateKey,
  onPick,
}: {
  value: number | null;
  target: number;
  dialerHours: number;
  rateKey: RateKey;
  onPick: (key: RateKey) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, () => setOpen(false));
  const meta = RATE_METRICS[rateKey];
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
  const displayValue = value == null ? "—" : value.toFixed(1);
  const hoursLabel = dialerHours > 0 ? `${dialerHours.toFixed(1)}h dialed today` : "No dialer time today";
  return (
    <article
      title={meta.hint}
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
        <span className={`text-[32px] font-semibold tabular-nums leading-none ${paceClass(pace)}`}>
          {displayValue}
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
      <p className="mt-2 text-[11px] text-slate-500">{hoursLabel}</p>
    </article>
  );
}

function HeadlineTile({ stat }: { stat: HeadlineStat }) {
  const target = Math.max(stat.target, 0);
  const pct = target > 0 ? Math.min(100, Math.round((stat.value / target) * 100)) : 0;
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
        <span className={`text-[32px] font-semibold tabular-nums leading-none ${paceClass(stat.pace)}`}>
          {stat.value}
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

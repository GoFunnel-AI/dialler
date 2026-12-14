import { useMemo, useState } from "react";
import {
  formatPct,
  formatSpeed,
  formatTalk,
  paceColor,
  partsET,
  type Pace,
} from "../lib/format";
import { SETTER_TARGET, buildDashboard, scaledTarget, type RangeKey, type SetterStats } from "../lib/metrics";
import { DPL_TARGET_HIGH, DPL_TARGET_LOW, useCrm } from "../state/CrmContext";
import { SETTERS } from "../data/seed";
import { Avatar } from "./ui";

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

interface Card {
  label: string;
  hint: string;
  value: string;
  target: string;
  pace: Pace;
}

function cardsFor(stats: SetterStats, scale: number, people: number): Card[] {
  const target = scaledTarget(scale, people);
  return [
    { label: "Dials", hint: "Outbound setter calls", value: String(stats.dials), target: fmtNum(target.dials), pace: paceColor(stats.dials, target.dials) },
    { label: "Connects", hint: "Answered calls", value: String(stats.connects), target: fmtNum(target.connects), pace: paceColor(stats.connects, target.connects) },
    { label: "Pickup", hint: "Connects divided by dials", value: formatPct(stats.pickupPct), target: `${SETTER_TARGET.pickupPct}%`, pace: paceColor(stats.pickupPct, target.pickupPct) },
    { label: "Over 2 min", hint: "Answered calls of at least 2 minutes", value: String(stats.convos), target: fmtNum(target.convos), pace: paceColor(stats.convos, target.convos) },
    { label: "Sets", hint: "Demos booked in the period", value: String(stats.sets), target: fmtNum(target.sets), pace: paceColor(stats.sets, target.sets) },
    { label: "Set rate", hint: "Sets divided by connects", value: formatPct(stats.setRatePct), target: `${SETTER_TARGET.setRatePct}%`, pace: paceColor(stats.setRatePct, target.setRatePct) },
    { label: "Show rate", hint: "Held demos divided by demos that were due", value: formatPct(stats.showRatePct), target: `${SETTER_TARGET.showRatePct}%`, pace: paceColor(stats.showRatePct, target.showRatePct) },
    { label: "Speed to lead", hint: "Median minutes from a new lead to the first dial. Lower is better.", value: formatSpeed(stats.speedMin), target: `${SETTER_TARGET.speedMin} min`, pace: paceColor(stats.speedMin, target.speedMin, true) },
    { label: "Talk time", hint: "Time on answered calls", value: formatTalk(stats.talkSec), target: formatTalk(target.talkSec), pace: paceColor(stats.talkSec, target.talkSec) },
    { label: "Dials/hr", hint: "Dials divided by US Eastern hours that had a dial", value: stats.dialsPerHour == null ? "—" : stats.dialsPerHour.toFixed(1), target: String(SETTER_TARGET.dialsPerHour), pace: paceColor(stats.dialsPerHour, target.dialsPerHour) },
  ];
}

function heatStyle(value: number, max: number): { background: string; color: string } {
  if (!value || !max) return { background: "#2c2c2e", color: "transparent" };
  const t = value / max;
  if (t < 0.25) return { background: "#1c3d66", color: "#d6e8ff" };
  if (t < 0.5) return { background: "#0a84ff", color: "#fff" };
  if (t < 0.75) return { background: "#409cff", color: "#fff" };
  return { background: "#64d2ff", color: "#041018" };
}

interface SetterExtras {
  outbound: number;
  triage: number;
  dpl: number;
  hoursWorked: number;
  points: number;
}

export function Reports() {
  const { state } = useCrm();
  const [range, setRange] = useState<RangeKey>("today");
  const now = new Date();
  const dash = buildDashboard(state, range, now);
  const cards = cardsFor(dash.team, dash.scale, 5);
  const one = scaledTarget(dash.scale, 1);
  const todayName = partsET(now).weekday;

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
        points: state.session.points[setter] ?? 0,
      };
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.activities, state.session.points]);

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

  const funnel = [
    ["Leads", dash.funnel.leads],
    ["Dials", dash.funnel.dials],
    ["Connects", dash.funnel.connects],
    ["Sets", dash.funnel.sets],
    ["Shows", dash.funnel.shows],
  ] as const;
  const funnelMax = Math.max(1, ...funnel.map((stage) => stage[1]));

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
        <div className="mt-4 grid grid-cols-5 gap-3">
          {cards.map((card) => (
            <article key={card.label} title={card.hint} className="relative overflow-hidden rounded-lg border border-slate-200 bg-white px-3 py-3 pl-4">
              <span className="absolute inset-y-0 left-0 w-1" style={{ background: card.pace === "green" ? "#10b981" : card.pace === "amber" ? "#f59e0b" : card.pace === "red" ? "#f43f5e" : "#e2e8f0" }} />
              <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{card.label}</div>
              <div className={`mt-1 text-[26px] font-semibold tabular-nums leading-none ${paceClass(card.pace)}`}>{card.value}</div>
              <div className="mt-2 text-[12px] text-slate-500">Target {card.target}</div>
            </article>
          ))}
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
                    "Points",
                    "Outbound",
                    "Triage",
                    "Connects",
                    "Pickup",
                    ">2 min",
                    "Sets",
                    "DPL",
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
                  const extra = extras[row.setter] ?? { outbound: 0, triage: 0, dpl: 0, hoursWorked: 0, points: 0 };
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
                      <td className="px-3 py-2 tabular-nums font-semibold text-amber-600">{extra.points}</td>
                      <Num n={extra.outbound} target={one.dials * 0.7} text={String(extra.outbound)} />
                      <Num n={extra.triage} target={one.dials * 0.3} text={String(extra.triage)} />
                      <Num n={row.connects} target={one.connects} text={String(row.connects)} />
                      <Num n={row.pickupPct} target={one.pickupPct} text={formatPct(row.pickupPct)} />
                      <Num n={row.convos} target={one.convos} text={String(row.convos)} />
                      <Num n={row.sets} target={one.sets} text={String(row.sets)} />
                      <td className={`px-3 py-2 tabular-nums font-medium ${paceClass(dplPaceRow)}`}>
                        {extra.dpl.toFixed(1)}
                      </td>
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

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-[15px] font-semibold">Dials Per Hour · US Eastern</h2>
            <p className="mt-1 text-[12px] text-slate-500">Hours from 8a to 7p. Darker cells had more dials.</p>
            <div className="mt-3 grid items-center gap-1" style={{ gridTemplateColumns: "36px repeat(12, minmax(0, 1fr))" }}>
              <span />
              {HOURS.map((hour) => (
                <span key={hour} className="text-center text-[10px] text-slate-400">
                  {hour}
                </span>
              ))}
              {DAYS.map((day, row) => (
                <div key={day} className="contents">
                  <span className={`text-[11px] ${day === todayName ? "font-semibold text-slate-900" : "text-slate-400"}`}>{day}</span>
                  {dash.heatmap[row]!.map((value, col) => {
                    const style = heatStyle(value, dash.heatMax);
                    return (
                      <span
                        key={`${day}-${col}`}
                        title={`${day} ${HOURS[col]}: ${value} dials`}
                        className="flex h-7 items-center justify-center rounded text-[10px] tabular-nums"
                        style={style}
                      >
                        {value || ""}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-[15px] font-semibold">Funnel</h2>
            <p className="mt-1 text-[12px] text-slate-500">Leads, dials, connects, sets, then shows. Repeat dials can outnumber leads.</p>
            <ol className="mt-4 space-y-3">
              {funnel.map(([label, count], index) => {
                const prev = index === 0 ? null : funnel[index - 1]![1];
                const ratio = prev && prev > 0 ? count / prev : null;
                const step = ratio != null && ratio <= 1 ? Math.round(ratio * 100) : null;
                return (
                  <li key={label}>
                    <div className="mb-1 flex items-baseline justify-between">
                      <span className="font-medium text-slate-800">{label}</span>
                      <span className="tabular-nums text-slate-600">
                        {count}
                        {step != null && <span className="ml-2 text-[12px] text-slate-400">{step}% of previous</span>}
                      </span>
                    </div>
                    <div className="h-2.5 overflow-hidden rounded-full bg-[#2c2c2e]">
                      <div className="h-full rounded-full bg-[#0a84ff]" style={{ width: `${Math.max(4, (count / funnelMax) * 100)}%` }} />
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>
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

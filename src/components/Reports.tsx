import { useState } from "react";
import {
  formatPct,
  formatSpeed,
  formatTalk,
  paceColor,
  partsET,
  type Pace,
} from "../lib/format";
import { SETTER_TARGET, buildDashboard, scaledTarget, type RangeKey, type SetterStats } from "../lib/metrics";
import { useCrm } from "../state/CrmContext";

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
  if (!value || !max) return { background: "#f1f5f9", color: "#94a3b8" };
  const t = value / max;
  if (t < 0.2) return { background: "#e0e7ff", color: "#312e81" };
  if (t < 0.45) return { background: "#c7d2fe", color: "#312e81" };
  if (t < 0.7) return { background: "#6366f1", color: "#fff" };
  return { background: "#312e81", color: "#fff" };
}

export function Reports() {
  const { state } = useCrm();
  const [range, setRange] = useState<RangeKey>("today");
  const now = new Date();
  const dash = buildDashboard(state, range, now);
  const cards = cardsFor(dash.team, dash.scale, 5);
  const one = scaledTarget(dash.scale, 1);
  const todayName = partsET(now).weekday;

  const funnel = [
    ["Leads", dash.funnel.leads],
    ["Dials", dash.funnel.dials],
    ["Connects", dash.funnel.connects],
    ["Sets", dash.funnel.sets],
    ["Shows", dash.funnel.shows],
  ] as const;
  const funnelMax = Math.max(1, ...funnel.map((stage) => stage[1]));

  return (
    <div className="thin-scroll h-full overflow-auto bg-[#f4f6f8]">
      <div className="mx-auto max-w-[1200px] px-6 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-slate-900">Setter Power Dialing</h1>
            <p className="mt-1 text-[13px] text-slate-500">
              {dash.label} · US Eastern · week starts Sunday
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
            {RANGES.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setRange(item.id)}
                className={`rounded-md px-3 py-1.5 text-[13px] font-medium ${range === item.id ? "bg-[#0c1322] text-white" : "text-slate-600 hover:bg-slate-50"}`}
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

        <section className="mt-4 overflow-hidden rounded-xl border border-slate-200 bg-white">
          <h2 className="border-b border-slate-100 px-4 py-3 text-[15px] font-semibold">Setter leaderboard</h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-left text-[13px]">
              <thead className="text-[11px] uppercase tracking-wide text-slate-500">
                <tr>
                  {["Setter", "Dials", "Connects", "Pickup", ">2 min", "Sets", "Set rate", "Show rate", "Speed", "Talk", "Dials/hr"].map((col) => (
                    <th key={col} className="px-3 py-2 font-semibold">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {dash.setters.map((row, index) => (
                  <tr key={row.setter} className="border-t border-slate-100">
                    <td className="px-3 py-2 font-medium text-slate-900">
                      {index + 1}. {row.setter}
                    </td>
                    <Num n={row.dials} target={one.dials} text={String(row.dials)} />
                    <Num n={row.connects} target={one.connects} text={String(row.connects)} />
                    <Num n={row.pickupPct} target={one.pickupPct} text={formatPct(row.pickupPct)} />
                    <Num n={row.convos} target={one.convos} text={String(row.convos)} />
                    <Num n={row.sets} target={one.sets} text={String(row.sets)} />
                    <Num n={row.setRatePct} target={one.setRatePct} text={formatPct(row.setRatePct)} />
                    <Num n={row.showRatePct} target={one.showRatePct} text={formatPct(row.showRatePct)} />
                    <Num n={row.speedMin} target={one.speedMin} lower text={formatSpeed(row.speedMin)} />
                    <Num n={row.talkSec} target={one.talkSec} text={formatTalk(row.talkSec)} />
                    <Num n={row.dialsPerHour} target={one.dialsPerHour} text={row.dialsPerHour == null ? "—" : row.dialsPerHour.toFixed(1)} />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="mt-4 grid gap-4 lg:grid-cols-[1.3fr_0.7fr]">
          <section className="rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="text-[15px] font-semibold">Dials by hour · US Eastern</h2>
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
                    <div className="h-3 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-[#1e3a5f]" style={{ width: `${Math.max(4, (count / funnelMax) * 100)}%` }} />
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

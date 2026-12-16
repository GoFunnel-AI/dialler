import { forwardRef, useEffect, useMemo, useRef, useState } from "react";
import { useCrm } from "../state/CrmContext";
import { partsET } from "../lib/format";
import { CURRENT_USER, SETTERS } from "../data/seed";

// Team cash target: $1.83M / month. Pro-rated for the day, week and month.
const MONTHLY_CASH_TARGET = 1_830_000;
const WEEKLY_CASH_TARGET = MONTHLY_CASH_TARGET / 4.33;
const DAILY_CASH_TARGET = MONTHLY_CASH_TARGET / 22;

const DAILY_SHOW_TARGET = 5;
const WEEKLY_SHOW_TARGET = 25;
const MONTHLY_SHOW_TARGET = 100;

const DAILY_BOOKING_TARGET = 15;
const PBC_TARGET = 5_500;

// Initial values are computed from the pro-rated target × a plausible
// delta multiplier (−25% to +35% range). This keeps the demo deltas
// realistic no matter what time of day the app boots — earlier, a
// $14k hardcoded Cash Today against a pro-rated 7am target of ~$4k
// read as "+99+%".
const INITIAL_DELTA = {
  cashToday: 0.96,
  cashWtd: 1.08,
  cashMtd: 0.94,
  showedToday: 1.2,
  showedWtd: 0.92,
  showedMtd: 1.05,
  pbc: 1.08,
};

type TickerId =
  | "cashToday"
  | "cashWtd"
  | "cashMtd"
  | "showedToday"
  | "showedWtd"
  | "showedMtd"
  | "pbc"
  | "rankToday";

function fmtMoney(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2).replace(/\.?0+$/, "")}M`;
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 10_000 ? 1 : 2).replace(/\.0$/, "")}k`;
  return `$${Math.round(n)}`;
}
function fmtMoneyFull(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}
function fmtCount(n: number): string {
  return String(Math.round(n));
}

function workdayElapsedPct(now: Date): number {
  const p = partsET(now);
  const mins = p.hour * 60 + p.minute;
  const startMin = 9 * 60;
  const endMin = 18 * 60;
  const frac = (mins - startMin) / (endMin - startMin);
  return Math.min(1, Math.max(0.05, frac));
}

function weekElapsedPct(now: Date): number {
  const monIdx = (partsETWeekdayIdx(now) + 6) % 7;
  if (monIdx > 4) return 1;
  const dayElapsed = workdayElapsedPct(now);
  return Math.min(1, Math.max(0.05, (monIdx + dayElapsed) / 5));
}

function monthElapsedPct(now: Date): number {
  const p = partsET(now);
  const daysInMonth = new Date(p.y, p.m, 0).getDate();
  return Math.min(1, Math.max(0.02, (p.d - 1 + workdayElapsedPct(now)) / daysInMonth));
}

function partsETWeekdayIdx(now: Date): number {
  const p = partsET(now);
  return new Date(Date.UTC(p.y, p.m - 1, p.d)).getUTCDay();
}

type TickerMode = "full" | "compact" | "today-only";

interface AltValue {
  label: string;
  value: string;
  actual: number;
  target: number;
}

interface MetricView {
  id: TickerId;
  subLabel: string;
  value: string;
  // Delta is computed against this pro-rated target; null = no pill (rank).
  actual?: number;
  target?: number;
  title: string;
  primary?: boolean;
  rank?: { current: number; total: number };
  altValues?: AltValue[];
}

interface Cluster {
  id: "cash" | "showed" | "pipeline";
  label: string;
  metrics: MetricView[];
}

export function TopTicker() {
  const { state } = useCrm();
  const now = useMemo(() => new Date(), []);

  const [cashToday, setCashToday] = useState(() =>
    Math.max(500, Math.round(DAILY_CASH_TARGET * workdayElapsedPct(new Date()) * INITIAL_DELTA.cashToday)),
  );
  const [cashWtd, setCashWtd] = useState(() =>
    Math.max(2500, Math.round(WEEKLY_CASH_TARGET * weekElapsedPct(new Date()) * INITIAL_DELTA.cashWtd)),
  );
  const [cashMtd, setCashMtd] = useState(() =>
    Math.max(10_000, Math.round(MONTHLY_CASH_TARGET * monthElapsedPct(new Date()) * INITIAL_DELTA.cashMtd)),
  );
  const [showedToday, setShowedToday] = useState(() =>
    Math.max(1, Math.round(DAILY_SHOW_TARGET * workdayElapsedPct(new Date()) * INITIAL_DELTA.showedToday)),
  );
  const [showedWtd, setShowedWtd] = useState(() =>
    Math.max(2, Math.round(WEEKLY_SHOW_TARGET * weekElapsedPct(new Date()) * INITIAL_DELTA.showedWtd)),
  );
  const [showedMtd, setShowedMtd] = useState(() =>
    Math.max(5, Math.round(MONTHLY_SHOW_TARGET * monthElapsedPct(new Date()) * INITIAL_DELTA.showedMtd)),
  );
  const [bookedToday, setBookedToday] = useState(() =>
    Math.max(1, Math.round(DAILY_BOOKING_TARGET * workdayElapsedPct(new Date()) * 1.02)),
  );
  const [flashes, setFlashes] = useState<Record<TickerId, boolean>>({
    cashToday: false,
    cashWtd: false,
    cashMtd: false,
    showedToday: false,
    showedWtd: false,
    showedMtd: false,
    pbc: false,
    rankToday: false,
  });

  const prevRankRef = useRef<number | null>(null);

  function flash(id: TickerId) {
    setFlashes((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      setFlashes((prev) => ({ ...prev, [id]: false }));
    }, 1200);
  }

  useEffect(() => {
    const cashAmounts = [12_500, 18_000, 7_500, 24_000, 9_750];
    let i = 0;
    const t = window.setInterval(() => {
      const amount = cashAmounts[i % cashAmounts.length]!;
      i += 1;
      setCashToday((v) => v + amount);
      setCashWtd((v) => v + amount);
      setCashMtd((v) => v + amount);
      flash("cashToday");
      flash("cashWtd");
      flash("cashMtd");
      flash("pbc");
    }, 38_000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    const t1 = window.setInterval(() => {
      setShowedToday((v) => v + 1);
      setShowedWtd((v) => v + 1);
      setShowedMtd((v) => v + 1);
      flash("showedToday");
      flash("showedWtd");
      flash("showedMtd");
    }, 42_000);
    const t2 = window.setInterval(() => {
      setBookedToday((v) => v + 1);
      flash("pbc");
    }, 55_000);
    return () => {
      window.clearInterval(t1);
      window.clearInterval(t2);
    };
  }, []);

  const dayE = workdayElapsedPct(now);
  const weekE = weekElapsedPct(now);
  const monthE = monthElapsedPct(now);

  const me = state.session.signedInAs ?? CURRENT_USER;
  const totalSetters = SETTERS.length;
  const { rank, myCount } = useMemo(() => {
    const counts: Record<string, number> = state.summit.counts ?? {};
    const sorted = [...SETTERS].sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));
    const idx = (sorted as readonly string[]).indexOf(me);
    if (idx < 0) {
      return { rank: 2, myCount: counts[sorted[1] ?? ""] ?? 0 };
    }
    return { rank: idx + 1, myCount: counts[me] ?? 0 };
  }, [state.summit.counts, me]);

  useEffect(() => {
    prevRankRef.current = rank;
  }, [rank]);

  useEffect(() => {
    if (myCount > 0) flash("rankToday");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myCount, rank]);

  const pbc = bookedToday > 0 ? cashToday / bookedToday : 0;

  const cashTargetDay = DAILY_CASH_TARGET * dayE;
  const cashTargetWeek = WEEKLY_CASH_TARGET * weekE;
  const cashTargetMonth = MONTHLY_CASH_TARGET * monthE;
  const showedTargetDay = DAILY_SHOW_TARGET * dayE;
  const showedTargetWeek = WEEKLY_SHOW_TARGET * weekE;
  const showedTargetMonth = MONTHLY_SHOW_TARGET * monthE;

  const clusters: Cluster[] = [
    {
      id: "cash",
      label: "Cash",
      metrics: [
        {
          id: "cashToday",
          subLabel: "Today",
          value: fmtMoney(cashToday),
          actual: cashToday,
          target: cashTargetDay,
          title: `${fmtMoneyFull(cashToday)} vs pro-rated daily target ${fmtMoneyFull(cashTargetDay)} (of ${fmtMoneyFull(DAILY_CASH_TARGET)} for the full workday).`,
          primary: true,
          altValues: [
            { label: "WTD", value: fmtMoney(cashWtd), actual: cashWtd, target: cashTargetWeek },
            { label: "MTD", value: fmtMoney(cashMtd), actual: cashMtd, target: cashTargetMonth },
          ],
        },
        {
          id: "cashWtd",
          subLabel: "WTD",
          value: fmtMoney(cashWtd),
          actual: cashWtd,
          target: cashTargetWeek,
          title: `${fmtMoneyFull(cashWtd)} vs pro-rated WTD target ${fmtMoneyFull(cashTargetWeek)} (of ${fmtMoneyFull(WEEKLY_CASH_TARGET)} for the full week).`,
        },
        {
          id: "cashMtd",
          subLabel: "MTD",
          value: fmtMoney(cashMtd),
          actual: cashMtd,
          target: cashTargetMonth,
          title: `${fmtMoneyFull(cashMtd)} vs pro-rated MTD target ${fmtMoneyFull(cashTargetMonth)} (of ${fmtMoneyFull(MONTHLY_CASH_TARGET)} for the full month).`,
        },
      ],
    },
    {
      id: "showed",
      label: "Showed",
      metrics: [
        {
          id: "showedToday",
          subLabel: "Today",
          value: fmtCount(showedToday),
          actual: showedToday,
          target: showedTargetDay,
          title: `${showedToday} shows today vs pro-rated ${Math.round(showedTargetDay)} (of ${DAILY_SHOW_TARGET} for the full workday).`,
          primary: true,
          altValues: [
            { label: "WTD", value: fmtCount(showedWtd), actual: showedWtd, target: showedTargetWeek },
            { label: "MTD", value: fmtCount(showedMtd), actual: showedMtd, target: showedTargetMonth },
          ],
        },
        {
          id: "showedWtd",
          subLabel: "WTD",
          value: fmtCount(showedWtd),
          actual: showedWtd,
          target: showedTargetWeek,
          title: `${showedWtd} shows WTD vs pro-rated ${Math.round(showedTargetWeek)} (of ${WEEKLY_SHOW_TARGET} for the full week).`,
        },
        {
          id: "showedMtd",
          subLabel: "MTD",
          value: fmtCount(showedMtd),
          actual: showedMtd,
          target: showedTargetMonth,
          title: `${showedMtd} shows MTD vs pro-rated ${Math.round(showedTargetMonth)} (of ${MONTHLY_SHOW_TARGET} for the full month).`,
        },
      ],
    },
    {
      id: "pipeline",
      label: "Pipeline",
      metrics: [
        {
          id: "pbc",
          subLabel: "$PBC",
          value: fmtMoney(pbc),
          actual: pbc,
          target: PBC_TARGET,
          title: `Cash per booked call today: ${fmtMoneyFull(pbc)} = ${fmtMoneyFull(cashToday)} cash ÷ ${bookedToday} booked calls. Target ${fmtMoneyFull(PBC_TARGET)}/call.`,
          primary: true,
        },
        {
          id: "rankToday",
          subLabel: "Rank",
          value: `#${rank} of ${totalSetters}`,
          title: `${me} · #${rank} of ${totalSetters} on today's leaderboard.`,
          primary: true,
          rank: { current: rank, total: totalSetters },
        },
      ],
    },
  ];

  const outerRef = useRef<HTMLDivElement | null>(null);
  const fullMeasureRef = useRef<HTMLDivElement | null>(null);
  const compactMeasureRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<TickerMode>("full");

  useEffect(() => {
    const outer = outerRef.current;
    const fullRef = fullMeasureRef.current;
    const compactRef = compactMeasureRef.current;
    if (!outer || !fullRef || !compactRef) return;
    const check = () => {
      const available = outer.clientWidth;
      const fullW = fullRef.scrollWidth;
      const compactW = compactRef.scrollWidth;
      if (fullW <= available) setMode("full");
      else if (compactW <= available) setMode("compact");
      else setMode("today-only");
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(outer);
    ro.observe(fullRef);
    ro.observe(compactRef);
    return () => ro.disconnect();
  }, [clusters]);

  return (
    <div
      ref={outerRef}
      aria-label="Team performance ticker (example data)"
      className="relative flex min-w-0 flex-1 items-stretch"
    >
      {/* Off-flow measurers mirror the full and compact layouts so we can
          pick the widest variant that actually fits. */}
      <div aria-hidden className="pointer-events-none invisible">
        <div className="absolute left-0 top-0 whitespace-nowrap">
          <TickerBar ref={fullMeasureRef} clusters={clusters} mode="full" flashes={NO_FLASHES} />
        </div>
        <div className="absolute left-0 top-0 whitespace-nowrap">
          <TickerBar ref={compactMeasureRef} clusters={clusters} mode="compact" flashes={NO_FLASHES} />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 items-stretch overflow-visible">
        <TickerBar clusters={clusters} mode={mode} flashes={flashes} />
      </div>
    </div>
  );
}

const NO_FLASHES: Record<TickerId, boolean> = {
  cashToday: false,
  cashWtd: false,
  cashMtd: false,
  showedToday: false,
  showedWtd: false,
  showedMtd: false,
  pbc: false,
  rankToday: false,
};

// Fixed per-cell widths so every metric column reads the same across sections.
// Rank fits a medal + '#N of M' on one line, so it needs a touch more room.
// Sized so full mode fits a single row at 1280px with 320px search and the
// 248px sidebar, per Raff's 3rd-pass spec.
const CELL_WIDTH = 70;
const RANK_WIDTH = 82;

/**
 * Raff's 3rd-pass ticker spec (Dec 2026).
 *
 * ONE continuous slim glass bar, ~52px tall. Three sections (Cash / Showed /
 * Pipeline) separated by 1px vertical dividers (rgba white 0.08), not boxes.
 * Each section opens with its label in Title Case ('Cash'), muted, 12px
 * medium, vertically centred inline. Metric cells all share a fixed width
 * so the three sections visually align, with no dead space on the right.
 */
const TickerBar = forwardRef<
  HTMLDivElement,
  { clusters: Cluster[]; mode: TickerMode; flashes: Record<TickerId, boolean> }
>(function TickerBar({ clusters, mode, flashes }, ref) {
  return (
    <div
      ref={ref}
      className="flex h-[52px] min-w-0 flex-1 items-stretch rounded-full border border-white/10 bg-white/[0.035] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      {clusters.map((cluster, i) => (
        <div
          key={cluster.id}
          className="flex min-w-0 flex-1 items-center justify-center gap-1.5 px-2"
          style={
            i > 0
              ? { borderLeft: "1px solid rgba(255,255,255,0.08)" }
              : undefined
          }
        >
          {cluster.metrics
            .filter((m) => (mode === "today-only" ? m.primary : true))
            .map((m, j) => (
              <MetricCell
                key={m.id}
                metric={m}
                flashing={flashes[m.id]}
                sectionLabel={j === 0 ? cluster.label : undefined}
              />
            ))}
        </div>
      ))}
    </div>
  );
});

function MetricCell({
  metric,
  flashing,
  sectionLabel,
}: {
  metric: MetricView;
  flashing: boolean;
  sectionLabel?: string;
}) {
  // Each cell is fixed-width (same for every metric across the bar). The
  // first cell in each section prefixes its column label with the section
  // name ('Cash Today', 'Shows Today', '$PBC') so the user can read the
  // bar without a separate inline section heading.
  const label = sectionLabel
    ? metric.rank
      ? sectionLabel
      : metric.subLabel === "$PBC"
        ? metric.subLabel
        : `${sectionLabel} ${metric.subLabel}`
    : metric.subLabel;

  // Rank cell: fixed width, one line, medal dot + '#2 of 5'.
  if (metric.rank) {
    return (
      <div
        className="flex shrink-0 flex-col items-start leading-tight"
        style={{ width: RANK_WIDTH }}
        title={metric.title}
      >
        <span className="text-[10px] font-medium tracking-[0.02em] text-white/50">
          Rank
        </span>
        <div className="mt-[2px] flex items-center gap-1">
          <RankDot rank={metric.rank.current} />
          <span className="text-[13.5px] font-semibold tabular-nums leading-none text-white">
            #{metric.rank.current}
          </span>
          <span className="text-[10.5px] tabular-nums leading-none text-white/50">
            of {metric.rank.total}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div
      className="flex shrink-0 flex-col items-start leading-tight"
      style={{ width: CELL_WIDTH }}
      title={metric.title}
    >
      <span className="truncate text-[10px] font-medium tracking-[0.02em] text-white/50">
        {label}
      </span>
      <div className="mt-[2px] flex items-baseline gap-1.5">
        <span
          className={`text-[15.5px] font-semibold leading-none tabular-nums transition-colors duration-500 ${
            flashing
              ? "text-emerald-200 drop-shadow-[0_0_8px_rgba(52,211,153,0.5)]"
              : "text-white"
          }`}
        >
          {metric.value}
        </span>
        {typeof metric.actual === "number" && typeof metric.target === "number" && (
          <DeltaText actual={metric.actual} target={metric.target} />
        )}
      </div>
    </div>
  );
}

function deltaPct(actual: number, target: number): number | null {
  if (!isFinite(target) || target <= 0) return null;
  const d = actual / target - 1;
  const pct = Math.round(d * 100);
  if (!isFinite(pct)) return null;
  return pct;
}

function DeltaText({ actual, target }: { actual: number; target: number }) {
  const pct = deltaPct(actual, target);
  if (pct == null) return null;
  const up = pct >= 0;
  const abs = Math.abs(pct);
  const display = abs > 999 ? "999+" : String(abs);
  // Inline-with-value delta: arrow + '11%', 11px semibold, saturated green / red.
  return (
    <span
      className="inline-flex items-baseline gap-[1px] text-[11px] font-semibold leading-none tabular-nums"
      style={{ color: up ? "#4ADE80" : "#F87171" }}
      aria-label={`${up ? "ahead of" : "behind"} pace by ${abs}%`}
    >
      <span aria-hidden className="leading-none">{up ? "↑" : "↓"}</span>
      {display}%
    </span>
  );
}

type MedalTier = "gold" | "silver" | "bronze" | "muted";

function medalTier(rank: number): MedalTier {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return "muted";
}

const DOT_PALETTE: Record<MedalTier, { fill: string; border: string; text: string }> = {
  gold: {
    fill: "linear-gradient(145deg, #fff0a3 0%, #f6c042 55%, #a9680f 100%)",
    border: "rgba(94,58,0,0.5)",
    text: "#3a2200",
  },
  silver: {
    fill: "linear-gradient(145deg, #f8fafc 0%, #cbd0d8 55%, #6c7380 100%)",
    border: "rgba(23,28,38,0.45)",
    text: "#1f2937",
  },
  bronze: {
    fill: "linear-gradient(145deg, #fbd9b2 0%, #c87a35 55%, #6a3611 100%)",
    border: "rgba(58,25,5,0.5)",
    text: "#3a1d08",
  },
  muted: {
    fill: "linear-gradient(145deg, rgba(255,255,255,0.14), rgba(255,255,255,0.06))",
    border: "rgba(255,255,255,0.28)",
    text: "rgba(255,255,255,0.8)",
  },
};

/**
 * Small 18px gradient circle with the rank number inside. Replaces the
 * ribbon-medal svg Raff called out as "clunky" in the 3rd-pass spec.
 */
function RankDot({ rank }: { rank: number }) {
  const p = DOT_PALETTE[medalTier(rank)];
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full"
      style={{
        width: 18,
        height: 18,
        background: p.fill,
        border: `1px solid ${p.border}`,
        boxShadow: "inset 0 1px 0 rgba(255,255,255,0.35)",
      }}
      role="img"
      aria-label={`Rank ${rank}`}
    >
      <span
        className="text-[10px] font-bold leading-none tabular-nums"
        style={{ color: p.text }}
      >
        {rank}
      </span>
    </span>
  );
}

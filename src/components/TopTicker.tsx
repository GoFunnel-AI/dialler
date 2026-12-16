import { forwardRef, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp, Minus } from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { partsET } from "../lib/format";
import { CURRENT_USER, SETTERS } from "../data/seed";

// Team cash target: $1.83M / month. Pro-rate for day and week.
const MONTHLY_CASH_TARGET = 1_830_000;
const WEEKLY_CASH_TARGET = MONTHLY_CASH_TARGET / 4.33;
const DAILY_CASH_TARGET = MONTHLY_CASH_TARGET / 22;

const DAILY_SHOW_TARGET = 5;
const WEEKLY_SHOW_TARGET = 25;
const MONTHLY_SHOW_TARGET = 100;

const PBC_TARGET = 1_200;

const BASE_CASH_TODAY = 14_250;
const BASE_CASH_WTD = 62_800;
const BASE_CASH_MTD = 238_400;
const BASE_SHOWED_TODAY = 6;
const BASE_SHOWED_WTD = 23;
const BASE_SHOWED_MTD = 71;
const BASE_BOOKED_TODAY = 11;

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

type TickerTrend = "up" | "down" | "flat";
type TickerMode = "full" | "compact" | "today-only";

interface MetricView {
  id: TickerId;
  subLabel: string;
  value: string;
  trend: TickerTrend;
  title: string;
  primary?: boolean; // shown in today-only mode
  rank?: { current: number; total: number };
  altValues?: { label: string; value: string; trend: TickerTrend }[];
}

interface Cluster {
  id: string;
  label: string;
  metrics: MetricView[];
}

export function TopTicker() {
  const { state } = useCrm();
  const now = useMemo(() => new Date(), []);

  const [cashToday, setCashToday] = useState(BASE_CASH_TODAY);
  const [cashWtd, setCashWtd] = useState(BASE_CASH_WTD);
  const [cashMtd, setCashMtd] = useState(BASE_CASH_MTD);
  const [showedToday, setShowedToday] = useState(BASE_SHOWED_TODAY);
  const [showedWtd, setShowedWtd] = useState(BASE_SHOWED_WTD);
  const [showedMtd, setShowedMtd] = useState(BASE_SHOWED_MTD);
  const [bookedToday, setBookedToday] = useState(BASE_BOOKED_TODAY);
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
  const prevRankMoveRef = useRef<TickerTrend>("flat");

  function flash(id: TickerId) {
    setFlashes((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      setFlashes((prev) => ({ ...prev, [id]: false }));
    }, 1200);
  }

  // Cash tick: lift Today, WTD and MTD together with the same inflow.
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

  // Show + booked ticks keep the strip alive.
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

  // Resolve the signed-in rep and their position on today's leaderboard.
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

  const rankMove: TickerTrend = useMemo(() => {
    if (prevRankRef.current == null) {
      prevRankRef.current = rank;
      return prevRankMoveRef.current;
    }
    if (rank < prevRankRef.current) {
      prevRankMoveRef.current = "up";
    } else if (rank > prevRankRef.current) {
      prevRankMoveRef.current = "down";
    }
    prevRankRef.current = rank;
    return prevRankMoveRef.current;
  }, [rank]);

  useEffect(() => {
    if (myCount > 0) flash("rankToday");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myCount, rank]);

  const pbc = bookedToday > 0 ? cashToday / bookedToday : 0;

  const cashTodayTrend: TickerTrend = cashToday >= DAILY_CASH_TARGET * dayE * 0.9 ? "up" : "down";
  const cashWtdTrend: TickerTrend = cashWtd >= WEEKLY_CASH_TARGET * weekE * 0.9 ? "up" : "down";
  const cashMtdTrend: TickerTrend = cashMtd >= MONTHLY_CASH_TARGET * monthE * 0.9 ? "up" : "down";
  const showedTodayTrend: TickerTrend = showedToday >= DAILY_SHOW_TARGET * dayE * 0.9 ? "up" : "down";
  const showedWtdTrend: TickerTrend = showedWtd >= WEEKLY_SHOW_TARGET * weekE * 0.9 ? "up" : "down";
  const showedMtdTrend: TickerTrend = showedMtd >= MONTHLY_SHOW_TARGET * monthE * 0.9 ? "up" : "down";
  const pbcTrend: TickerTrend = pbc >= PBC_TARGET ? "up" : "down";

  const clusters: Cluster[] = [
    {
      id: "cash",
      label: "Cash",
      metrics: [
        {
          id: "cashToday",
          subLabel: "Today",
          value: fmtMoney(cashToday),
          trend: cashTodayTrend,
          title: `${fmtMoneyFull(cashToday)} vs pro-rated daily target ${fmtMoneyFull(DAILY_CASH_TARGET * dayE)} (of ${fmtMoneyFull(DAILY_CASH_TARGET)} for the full workday).`,
          primary: true,
          altValues: [
            { label: "WTD", value: fmtMoney(cashWtd), trend: cashWtdTrend },
            { label: "MTD", value: fmtMoney(cashMtd), trend: cashMtdTrend },
          ],
        },
        {
          id: "cashWtd",
          subLabel: "WTD",
          value: fmtMoney(cashWtd),
          trend: cashWtdTrend,
          title: `${fmtMoneyFull(cashWtd)} vs pro-rated WTD target ${fmtMoneyFull(WEEKLY_CASH_TARGET * weekE)} (of ${fmtMoneyFull(WEEKLY_CASH_TARGET)} for the full week).`,
        },
        {
          id: "cashMtd",
          subLabel: "MTD",
          value: fmtMoney(cashMtd),
          trend: cashMtdTrend,
          title: `${fmtMoneyFull(cashMtd)} vs pro-rated MTD target ${fmtMoneyFull(MONTHLY_CASH_TARGET * monthE)} (of ${fmtMoneyFull(MONTHLY_CASH_TARGET)} for the full month).`,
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
          trend: showedTodayTrend,
          title: `${showedToday} shows today vs pro-rated ${Math.round(DAILY_SHOW_TARGET * dayE)} (of ${DAILY_SHOW_TARGET} for the full workday).`,
          primary: true,
          altValues: [
            { label: "WTD", value: fmtCount(showedWtd), trend: showedWtdTrend },
            { label: "MTD", value: fmtCount(showedMtd), trend: showedMtdTrend },
          ],
        },
        {
          id: "showedWtd",
          subLabel: "WTD",
          value: fmtCount(showedWtd),
          trend: showedWtdTrend,
          title: `${showedWtd} shows WTD vs pro-rated ${Math.round(WEEKLY_SHOW_TARGET * weekE)} (of ${WEEKLY_SHOW_TARGET} for the full week).`,
        },
        {
          id: "showedMtd",
          subLabel: "MTD",
          value: fmtCount(showedMtd),
          trend: showedMtdTrend,
          title: `${showedMtd} shows MTD vs pro-rated ${Math.round(MONTHLY_SHOW_TARGET * monthE)} (of ${MONTHLY_SHOW_TARGET} for the full month).`,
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
          trend: pbcTrend,
          title: `Cash per booked call today: ${fmtMoneyFull(pbc)} = ${fmtMoneyFull(cashToday)} cash ÷ ${bookedToday} booked calls. Target ${fmtMoneyFull(PBC_TARGET)}/call.`,
          primary: true,
        },
        {
          id: "rankToday",
          subLabel: "Rank",
          value: `#${rank} of ${totalSetters}`,
          trend: rankMove,
          title: `${me} · #${rank} of ${totalSetters} on today's leaderboard${rankMove !== "flat" ? ` (${rankMove === "up" ? "climbed" : "dropped"} since earlier today)` : ""}.`,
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
      // The bar fills the outer flex, minus the bar's own 24px padding and
      // 2px border. Compare that to each layout's natural width.
      const available = outer.clientWidth - 26;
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
          pick the widest variant that actually fits the available space.
          Each sits in its own absolute wrapper so it sizes to its own
          content instead of sharing the parent's shrink-to-fit width. */}
      <div aria-hidden className="pointer-events-none invisible">
        <div className="absolute left-0 top-0 whitespace-nowrap">
          <ClustersRow ref={fullMeasureRef} clusters={clusters} mode="full" flashes={NO_FLASHES} />
        </div>
        <div className="absolute left-0 top-0 whitespace-nowrap">
          <ClustersRow ref={compactMeasureRef} clusters={clusters} mode="compact" flashes={NO_FLASHES} />
        </div>
      </div>
      <div className="flex h-11 min-w-0 flex-1 items-center overflow-visible rounded-xl border border-white/10 bg-white/[0.035] px-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
        <ClustersRow clusters={clusters} mode={mode} flashes={flashes} />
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

const ClustersRow = forwardRef<
  HTMLDivElement,
  { clusters: Cluster[]; mode: TickerMode; flashes: Record<TickerId, boolean> }
>(function ClustersRow({ clusters, mode, flashes }, ref) {
  const outerGap = mode === "full" ? "gap-3.5" : "gap-1.5";
  const clusterGap = mode === "full" ? "gap-3" : "gap-1.5";
  const metricGap = mode === "full" ? "gap-3" : "gap-1.5";
  return (
    <div ref={ref} className={`flex items-center ${outerGap}`}>
      {clusters.map((cluster, i) => (
        <div key={cluster.id} className={`flex items-center ${clusterGap}`}>
          {i > 0 && (
            <span
              className={`${mode === "full" ? "h-6" : "h-5"} w-px shrink-0 bg-white/10`}
              aria-hidden
            />
          )}
          <ClusterLabel>{cluster.label}</ClusterLabel>
          <div className={`flex items-center ${metricGap}`}>
            {cluster.metrics
              .filter((m) => (mode === "today-only" ? m.primary : true))
              .map((m) => (
                <MetricCell key={m.id} metric={m} mode={mode} flashing={flashes[m.id]} />
              ))}
          </div>
        </div>
      ))}
    </div>
  );
});

function ClusterLabel({ children }: { children: ReactNode }) {
  return (
    <span className="shrink-0 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/35">
      {children}
    </span>
  );
}

function MetricCell({
  metric,
  mode,
  flashing,
}: {
  metric: MetricView;
  mode: TickerMode;
  flashing: boolean;
}) {
  const isRank = Boolean(metric.rank);
  const showSub = mode === "full";
  const hasPopover = mode === "today-only" && metric.altValues && metric.altValues.length > 0;

  const rowContent = isRank && metric.rank ? (
    <div className="flex items-center gap-1.5">
      <RankMedal rank={metric.rank.current} />
      <span className="text-[11px] font-medium tabular-nums text-white/50">
        of {metric.rank.total}
      </span>
    </div>
  ) : (
    <div className={`flex items-center ${mode === "full" ? "gap-1.5" : "gap-1"}`}>
      <span
        className={`text-[14px] font-semibold tabular-nums leading-none transition-colors duration-500 ${
          flashing
            ? "text-emerald-200 drop-shadow-[0_0_8px_rgba(52,211,153,0.5)]"
            : "text-white"
        }`}
      >
        {metric.value}
      </span>
      {mode === "full" ? (
        <TrendPill trend={metric.trend} />
      ) : (
        <TrendChevron trend={metric.trend} />
      )}
    </div>
  );

  const valueBlock = (
    <div className="flex min-w-0 shrink-0 flex-col items-start gap-[2px] leading-none">
      {showSub && (
        <span className="text-[10px] font-medium uppercase tracking-wide text-white/45">
          {metric.subLabel}
        </span>
      )}
      {rowContent}
    </div>
  );

  if (!hasPopover) {
    return (
      <div className="shrink-0" title={metric.title}>
        {valueBlock}
      </div>
    );
  }

  return (
    <div className="group relative shrink-0" title={metric.title}>
      {valueBlock}
      <div className="pointer-events-none invisible absolute left-1/2 top-full z-40 mt-2 -translate-x-1/2 opacity-0 transition duration-150 group-hover:visible group-hover:opacity-100">
        <div className="rounded-xl border border-white/10 bg-[#161619]/95 px-3 py-2 shadow-xl backdrop-blur-md">
          <div className="flex flex-col gap-1.5">
            {metric.altValues!.map((alt) => (
              <div key={alt.label} className="flex items-center justify-between gap-3">
                <span className="text-[10px] font-medium uppercase tracking-wide text-white/45">
                  {alt.label}
                </span>
                <div className="flex items-center gap-1.5">
                  <span className="text-[12px] font-semibold tabular-nums text-white">
                    {alt.value}
                  </span>
                  <TrendPill trend={alt.trend} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

type MedalTier = "gold" | "silver" | "bronze" | "muted";

function medalTier(rank: number): MedalTier {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return "muted";
}

const MEDAL_PALETTE: Record<MedalTier, {
  top: string; mid: string; bot: string; ring: string; text: string;
  ribbonA: string; ribbonB: string; glow?: string;
}> = {
  gold: {
    top: "#fff4bf", mid: "#f6c042", bot: "#a9680f",
    ring: "rgba(94,58,0,0.55)", text: "#3a2200",
    ribbonA: "#dc2626", ribbonB: "#1e40af",
    glow: "drop-shadow(0 0 4px rgba(251,191,36,0.6))",
  },
  silver: {
    top: "#f8fafc", mid: "#cbd0d8", bot: "#6c7380",
    ring: "rgba(23,28,38,0.55)", text: "#1f2937",
    ribbonA: "#7c3aed", ribbonB: "#1e40af",
  },
  bronze: {
    top: "#fbd9b2", mid: "#c87a35", bot: "#6a3611",
    ring: "rgba(58,25,5,0.55)", text: "#3a1d08",
    ribbonA: "#dc2626", ribbonB: "#0f172a",
  },
  muted: {
    top: "rgba(255,255,255,0.12)", mid: "rgba(255,255,255,0.07)", bot: "rgba(255,255,255,0.03)",
    ring: "rgba(255,255,255,0.3)", text: "rgba(255,255,255,0.78)",
    ribbonA: "rgba(255,255,255,0.14)", ribbonB: "rgba(255,255,255,0.08)",
  },
};

function RankMedal({ rank }: { rank: number }) {
  const tier = medalTier(rank);
  const p = MEDAL_PALETTE[tier];
  const gradId = `rankMedal-${tier}`;
  return (
    <svg
      width="22"
      height="26"
      viewBox="0 0 22 26"
      role="img"
      aria-label={`Rank ${rank}`}
      style={p.glow ? { filter: p.glow } : undefined}
    >
      <defs>
        <linearGradient id={gradId} x1="0.5" y1="0" x2="0.5" y2="1">
          <stop offset="0%" stopColor={p.top} />
          <stop offset="55%" stopColor={p.mid} />
          <stop offset="100%" stopColor={p.bot} />
        </linearGradient>
      </defs>
      {/* Ribbon tabs behind the disc */}
      <path d="M4.5 1 L8.5 1 L10.5 10 L2.5 10 Z" fill={p.ribbonA} opacity="0.9" />
      <path d="M13.5 1 L17.5 1 L19.5 10 L11.5 10 Z" fill={p.ribbonB} opacity="0.9" />
      {/* Disc */}
      <circle
        cx="11"
        cy="16"
        r="8.5"
        fill={`url(#${gradId})`}
        stroke={p.ring}
        strokeWidth="0.75"
      />
      {/* Inner rim */}
      <circle cx="11" cy="16" r="7" fill="none" stroke="rgba(0,0,0,0.12)" strokeWidth="0.4" />
      {/* Sheen */}
      <ellipse cx="7.5" cy="12.8" rx="3.2" ry="1.6" fill="white" opacity="0.35" />
      {/* Number */}
      <text
        x="11"
        y="19.3"
        textAnchor="middle"
        fontSize="9.5"
        fontWeight="800"
        fill={p.text}
        fontFamily="Inter, system-ui, sans-serif"
      >
        {rank}
      </text>
    </svg>
  );
}

function TrendChevron({ trend }: { trend: TickerTrend }) {
  if (trend === "flat") {
    return <Minus size={10} strokeWidth={2.6} className="text-white/45" aria-hidden />;
  }
  const up = trend === "up";
  return up ? (
    <ChevronUp size={12} strokeWidth={2.8} className="text-emerald-300" aria-hidden />
  ) : (
    <ChevronDown size={12} strokeWidth={2.8} className="text-rose-300" aria-hidden />
  );
}

function TrendPill({ trend }: { trend: TickerTrend }) {
  if (trend === "flat") {
    return (
      <span className="inline-flex h-[16px] items-center justify-center rounded-full bg-white/[0.06] px-1 text-white/45">
        <Minus size={9} strokeWidth={2.4} aria-hidden />
      </span>
    );
  }
  const up = trend === "up";
  return (
    <span
      className={`inline-flex h-[16px] items-center justify-center rounded-full px-1 ${
        up ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"
      }`}
      aria-label={up ? "on pace" : "behind pace"}
    >
      {up ? (
        <ChevronUp size={11} strokeWidth={2.5} aria-hidden />
      ) : (
        <ChevronDown size={11} strokeWidth={2.5} aria-hidden />
      )}
    </span>
  );
}

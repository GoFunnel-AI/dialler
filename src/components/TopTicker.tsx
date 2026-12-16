import { forwardRef, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronUp } from "lucide-react";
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
          pick the widest variant that actually fits. Each sits in its own
          absolute wrapper so it sizes to its own content. */}
      <div aria-hidden className="pointer-events-none invisible">
        <div className="absolute left-0 top-0 whitespace-nowrap">
          <ClustersRow ref={fullMeasureRef} clusters={clusters} mode="full" flashes={NO_FLASHES} />
        </div>
        <div className="absolute left-0 top-0 whitespace-nowrap">
          <ClustersRow ref={compactMeasureRef} clusters={clusters} mode="compact" flashes={NO_FLASHES} />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 items-stretch overflow-visible">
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
  return (
    <div ref={ref} className="flex min-w-0 flex-1 items-stretch gap-3">
      {clusters.map((cluster) => (
        <ClusterCard key={cluster.id} cluster={cluster} mode={mode} flashes={flashes} />
      ))}
    </div>
  );
});

function ClusterCard({
  cluster,
  mode,
  flashes,
}: {
  cluster: Cluster;
  mode: TickerMode;
  flashes: Record<TickerId, boolean>;
}) {
  const metrics = cluster.metrics.filter((m) => (mode === "today-only" ? m.primary : true));
  // Equal-height segments, 16px horizontal padding, shared glass style.
  // Height is driven by the 72px header the ticker sits in (items-stretch).
  return (
    <div className="flex shrink-0 flex-col justify-center rounded-2xl border border-white/10 bg-white/[0.035] px-4 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
      <ClusterLabel>{cluster.label}</ClusterLabel>
      <div className="mt-[3px] flex items-start gap-5">
        {metrics.map((m) => (
          <MetricColumn key={m.id} metric={m} mode={mode} flashing={flashes[m.id]} />
        ))}
      </div>
    </div>
  );
}

function ClusterLabel({ children }: { children: ReactNode }) {
  return (
    <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/55">
      {children}
    </span>
  );
}

function MetricColumn({
  metric,
  mode,
  flashing,
}: {
  metric: MetricView;
  mode: TickerMode;
  flashing: boolean;
}) {
  const isRank = Boolean(metric.rank);
  const hasPopover = mode === "today-only" && metric.altValues && metric.altValues.length > 0;

  if (isRank && metric.rank) {
    // Rank is its own column: medal on the left, '#2' next to it, 'of 5' muted underneath.
    return (
      <div className="flex shrink-0 items-center gap-1.5" title={metric.title}>
        <RankMedal rank={metric.rank.current} />
        <div className="flex flex-col leading-tight">
          <span className="text-[14px] font-semibold tabular-nums text-white">
            #{metric.rank.current}
          </span>
          <span className="text-[10px] tabular-nums text-white/45">of {metric.rank.total}</span>
        </div>
      </div>
    );
  }

  const column = (
    <div className="flex shrink-0 flex-col items-start leading-tight">
      <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-white/45">
        {metric.subLabel}
      </span>
      <span
        className={`mt-[1px] text-[17px] font-semibold tabular-nums leading-tight transition-colors duration-500 ${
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
  );

  if (!hasPopover) {
    return (
      <div className="shrink-0" title={metric.title}>
        {column}
      </div>
    );
  }

  return (
    <div className="group relative shrink-0" title={metric.title}>
      {column}
      <div className="pointer-events-none invisible absolute left-1/2 top-full z-40 mt-2 -translate-x-1/2 opacity-0 transition duration-150 group-hover:visible group-hover:opacity-100">
        <div className="rounded-xl border border-white/10 bg-[#161619]/95 px-3 py-2 shadow-xl backdrop-blur-md">
          <div className="flex flex-col gap-1.5">
            {metric.altValues!.map((alt) => (
              <div key={alt.label} className="flex items-center justify-between gap-3">
                <span className="text-[10px] font-medium uppercase tracking-wide text-white/45">
                  {alt.label}
                </span>
                <div className="flex flex-col items-end leading-tight">
                  <span className="text-[13px] font-semibold tabular-nums text-white">
                    {alt.value}
                  </span>
                  <DeltaText actual={alt.actual} target={alt.target} />
                </div>
              </div>
            ))}
          </div>
        </div>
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
  // Cap the magnitude so a demo spike can't blow out the ticker layout.
  const display = abs > 999 ? "999+" : String(abs);
  return (
    <span
      className={`mt-[1px] inline-flex items-center gap-0.5 text-[11px] font-medium leading-none tabular-nums ${
        up ? "text-emerald-300" : "text-rose-300"
      }`}
      aria-label={`${up ? "ahead of" : "behind"} pace by ${abs}%`}
    >
      {up ? (
        <ChevronUp size={10} strokeWidth={2.8} aria-hidden />
      ) : (
        <ChevronDown size={10} strokeWidth={2.8} aria-hidden />
      )}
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

const MEDAL_PALETTE: Record<MedalTier, {
  top: string; mid: string; bot: string; ring: string; text: string;
  ribbonA: string; ribbonB: string; glow?: string;
}> = {
  gold: {
    top: "#fff4bf", mid: "#f6c042", bot: "#a9680f",
    ring: "rgba(94,58,0,0.55)", text: "#3a2200",
    ribbonA: "#dc2626", ribbonB: "#1e40af",
    glow: "drop-shadow(0 0 5px rgba(251,191,36,0.65))",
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
      width="26"
      height="30"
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
      <path d="M4.5 1 L8.5 1 L10.5 10 L2.5 10 Z" fill={p.ribbonA} opacity="0.9" />
      <path d="M13.5 1 L17.5 1 L19.5 10 L11.5 10 Z" fill={p.ribbonB} opacity="0.9" />
      <circle cx="11" cy="16" r="8.5" fill={`url(#${gradId})`} stroke={p.ring} strokeWidth="0.75" />
      <circle cx="11" cy="16" r="7" fill="none" stroke="rgba(0,0,0,0.12)" strokeWidth="0.4" />
      <ellipse cx="7.5" cy="12.8" rx="3.2" ry="1.6" fill="white" opacity="0.35" />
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

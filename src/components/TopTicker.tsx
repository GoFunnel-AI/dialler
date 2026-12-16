import { useEffect, useMemo, useRef, useState } from "react";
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
const WEEKLY_BOOKING_TARGET = 75;
const MONTHLY_BOOKING_TARGET = 330;
const PBC_TARGET = 5_500;

// Initial values are computed from the pro-rated target × a plausible delta
// multiplier (−25% to +35% range) so the demo deltas read sensibly at any
// time of day.
const INITIAL_DELTA = {
  cashToday: 0.96,
  cashWtd: 1.08,
  cashMtd: 0.94,
  showedToday: 1.2,
  showedWtd: 0.92,
  showedMtd: 1.05,
  bookedToday: 1.02,
  bookedWtd: 0.97,
  bookedMtd: 1.03,
};

type TickerId =
  | "cashToday"
  | "cashWtd"
  | "cashMtd"
  | "showedToday"
  | "showedWtd"
  | "showedMtd"
  | "pbcToday"
  | "pbcWtd"
  | "pbcMtd"
  | "rankToday";

/**
 * Raff's 4th-pass format spec: $51.2k, $241k, $868k, $1.2M.
 * One decimal below 100k; no decimals at 100k or more; M with one decimal.
 */
function fmtMoney(n: number): string {
  if (n >= 1_000_000) {
    return `$${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  }
  if (n >= 100_000) {
    return `$${Math.round(n / 1000)}k`;
  }
  if (n >= 1000) {
    return `$${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  }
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

interface MetricView {
  id: TickerId;
  subLabel: string;
  value: string;
  // Delta is computed against this pro-rated target; null = no pill (rank).
  actual?: number;
  target?: number;
  title: string;
}

interface Period {
  id: "tdy" | "wtd" | "mtd";
  label: string;
  cells: MetricView[]; // [Cash, Showed, $PBC]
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
    Math.max(1, Math.round(DAILY_BOOKING_TARGET * workdayElapsedPct(new Date()) * INITIAL_DELTA.bookedToday)),
  );
  const [bookedWtd, setBookedWtd] = useState(() =>
    Math.max(2, Math.round(WEEKLY_BOOKING_TARGET * weekElapsedPct(new Date()) * INITIAL_DELTA.bookedWtd)),
  );
  const [bookedMtd, setBookedMtd] = useState(() =>
    Math.max(10, Math.round(MONTHLY_BOOKING_TARGET * monthElapsedPct(new Date()) * INITIAL_DELTA.bookedMtd)),
  );
  const [flashes, setFlashes] = useState<Record<TickerId, boolean>>({
    cashToday: false,
    cashWtd: false,
    cashMtd: false,
    showedToday: false,
    showedWtd: false,
    showedMtd: false,
    pbcToday: false,
    pbcWtd: false,
    pbcMtd: false,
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
      flash("pbcToday");
      flash("pbcWtd");
      flash("pbcMtd");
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
      setBookedWtd((v) => v + 1);
      setBookedMtd((v) => v + 1);
      flash("pbcToday");
      flash("pbcWtd");
      flash("pbcMtd");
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

  const pbcToday = bookedToday > 0 ? cashToday / bookedToday : 0;
  const pbcWtd = bookedWtd > 0 ? cashWtd / bookedWtd : 0;
  const pbcMtd = bookedMtd > 0 ? cashMtd / bookedMtd : 0;

  const cashTargetDay = DAILY_CASH_TARGET * dayE;
  const cashTargetWeek = WEEKLY_CASH_TARGET * weekE;
  const cashTargetMonth = MONTHLY_CASH_TARGET * monthE;
  const showedTargetDay = DAILY_SHOW_TARGET * dayE;
  const showedTargetWeek = WEEKLY_SHOW_TARGET * weekE;
  const showedTargetMonth = MONTHLY_SHOW_TARGET * monthE;

  const periods: Period[] = [
    {
      id: "tdy",
      label: "TDY",
      cells: [
        {
          id: "cashToday",
          subLabel: "Cash",
          value: fmtMoney(cashToday),
          actual: cashToday,
          target: cashTargetDay,
          title: `${fmtMoneyFull(cashToday)} cash today vs pro-rated ${fmtMoneyFull(cashTargetDay)} (of ${fmtMoneyFull(DAILY_CASH_TARGET)} for the full workday).`,
        },
        {
          id: "showedToday",
          subLabel: "Showed",
          value: fmtCount(showedToday),
          actual: showedToday,
          target: showedTargetDay,
          title: `${showedToday} shows today vs pro-rated ${Math.round(showedTargetDay)} (of ${DAILY_SHOW_TARGET} for the full workday).`,
        },
        {
          id: "pbcToday",
          subLabel: "$PBC",
          value: fmtMoney(pbcToday),
          actual: pbcToday,
          target: PBC_TARGET,
          title: `Cash per booked call today: ${fmtMoneyFull(pbcToday)} = ${fmtMoneyFull(cashToday)} cash ÷ ${bookedToday} booked calls. Target ${fmtMoneyFull(PBC_TARGET)}/call.`,
        },
      ],
    },
    {
      id: "wtd",
      label: "WTD",
      cells: [
        {
          id: "cashWtd",
          subLabel: "Cash",
          value: fmtMoney(cashWtd),
          actual: cashWtd,
          target: cashTargetWeek,
          title: `${fmtMoneyFull(cashWtd)} cash WTD vs pro-rated ${fmtMoneyFull(cashTargetWeek)} (of ${fmtMoneyFull(WEEKLY_CASH_TARGET)} for the full week).`,
        },
        {
          id: "showedWtd",
          subLabel: "Showed",
          value: fmtCount(showedWtd),
          actual: showedWtd,
          target: showedTargetWeek,
          title: `${showedWtd} shows WTD vs pro-rated ${Math.round(showedTargetWeek)} (of ${WEEKLY_SHOW_TARGET} for the full week).`,
        },
        {
          id: "pbcWtd",
          subLabel: "$PBC",
          value: fmtMoney(pbcWtd),
          actual: pbcWtd,
          target: PBC_TARGET,
          title: `Cash per booked call WTD: ${fmtMoneyFull(pbcWtd)} = ${fmtMoneyFull(cashWtd)} cash ÷ ${bookedWtd} booked calls. Target ${fmtMoneyFull(PBC_TARGET)}/call.`,
        },
      ],
    },
    {
      id: "mtd",
      label: "MTD",
      cells: [
        {
          id: "cashMtd",
          subLabel: "Cash",
          value: fmtMoney(cashMtd),
          actual: cashMtd,
          target: cashTargetMonth,
          title: `${fmtMoneyFull(cashMtd)} cash MTD vs pro-rated ${fmtMoneyFull(cashTargetMonth)} (of ${fmtMoneyFull(MONTHLY_CASH_TARGET)} for the full month).`,
        },
        {
          id: "showedMtd",
          subLabel: "Showed",
          value: fmtCount(showedMtd),
          actual: showedMtd,
          target: showedTargetMonth,
          title: `${showedMtd} shows MTD vs pro-rated ${Math.round(showedTargetMonth)} (of ${MONTHLY_SHOW_TARGET} for the full month).`,
        },
        {
          id: "pbcMtd",
          subLabel: "$PBC",
          value: fmtMoney(pbcMtd),
          actual: pbcMtd,
          target: PBC_TARGET,
          title: `Cash per booked call MTD: ${fmtMoneyFull(pbcMtd)} = ${fmtMoneyFull(cashMtd)} cash ÷ ${bookedMtd} booked calls. Target ${fmtMoneyFull(PBC_TARGET)}/call.`,
        },
      ],
    },
  ];

  // Container-based collapse per the 4th-pass spec: show all three period
  // panels when the ticker has at least ~740px (the width at which no
  // value inside any cell wraps or collides with the next column at 17px
  // semibold); otherwise show only the TDY panel. Rank always sits at the
  // far right, inside the same bar, with its own left divider.
  const outerRef = useRef<HTMLDivElement | null>(null);
  const wide = useContainerWideEnough(outerRef, 740);
  const visiblePeriods = wide ? periods : periods.filter((p) => p.id === "tdy");

  return (
    <div
      ref={outerRef}
      aria-label="Team performance ticker (example data)"
      className="relative flex h-[68px] min-w-0 flex-1 items-stretch overflow-hidden rounded-2xl border border-white/10 bg-white/[0.035] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
    >
      {visiblePeriods.map((p, i) => (
        <PeriodPanel
          key={p.id}
          period={p}
          flashes={flashes}
          hasLeftDivider={i > 0}
        />
      ))}
      <RankBadge rank={rank} total={totalSetters} me={me} flashing={flashes.rankToday} />
    </div>
  );
}

function useContainerWideEnough(
  ref: React.RefObject<HTMLDivElement | null>,
  min: number,
): boolean {
  const [ok, setOk] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const check = () => setOk(el.clientWidth >= min);
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, min]);
  return ok;
}

/**
 * One of the three equal period panels in the 4th-pass ticker. Vertical
 * stack: TDY / WTD / MTD title at top-left, then an equal 3-column grid of
 * Cash / Showed / $PBC cells below. Values share baselines across every
 * cell + every panel because each cell uses the same vertical rows:
 * label (10px) → value (17px) → delta pill (16px reserved).
 */
function PeriodPanel({
  period,
  flashes,
  hasLeftDivider,
}: {
  period: Period;
  flashes: Record<TickerId, boolean>;
  hasLeftDivider: boolean;
}) {
  return (
    <div
      className="flex min-w-0 flex-1 flex-col justify-center px-4 py-1"
      style={hasLeftDivider ? { borderLeft: "1px solid rgba(255,255,255,0.08)" } : undefined}
    >
      <span
        className="truncate text-[11px] font-medium leading-none text-white/55"
        style={{ letterSpacing: "0.02em" }}
      >
        {period.label}
      </span>
      <div
        className="mt-1 grid min-w-0 grid-cols-3 items-start gap-x-4"
      >
        {period.cells.map((m) => (
          <MetricCell key={m.id} metric={m} flashing={flashes[m.id]} />
        ))}
      </div>
    </div>
  );
}

/**
 * One metric cell inside a period panel. Three vertical rows so values
 * line up on the same baseline across every cell:
 *   1. sub-label (10px muted) — Cash / Showed / $PBC
 *   2. value (17px semibold tabular white)
 *   3. delta pill (emerald / rose 12% fill, 10px). 16px reserved height
 *      even when there is no delta so the row stays aligned.
 */
function MetricCell({ metric, flashing }: { metric: MetricView; flashing: boolean }) {
  return (
    <div className="flex min-w-0 flex-col items-start leading-none" title={metric.title}>
      <span
        className="truncate text-[10px] font-medium text-white/45"
        style={{ letterSpacing: "0.02em" }}
      >
        {metric.subLabel}
      </span>
      <div className="mt-0.5 whitespace-nowrap">
        <span
          className={`text-[17px] font-semibold leading-none tabular-nums transition-colors duration-500 ${
            flashing
              ? "text-emerald-200 drop-shadow-[0_0_8px_rgba(52,211,153,0.5)]"
              : "text-white"
          }`}
        >
          {metric.value}
        </span>
      </div>
      <div className="mt-0.5 h-[14px]">
        {typeof metric.actual === "number" && typeof metric.target === "number" ? (
          <DeltaPill actual={metric.actual} target={metric.target} />
        ) : null}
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

/**
 * Pastel delta pill — emerald 12% fill + emerald-300 text when ahead, rose
 * 12% + rose-300 when behind. Rounded-full, 10px semibold, 2px / 6px
 * padding, cap 999+% both directions.
 */
function DeltaPill({ actual, target }: { actual: number; target: number }) {
  const pct = deltaPct(actual, target);
  if (pct == null) return null;
  const up = pct >= 0;
  const abs = Math.abs(pct);
  const display = abs > 999 ? "999+" : String(abs);
  return (
    <span
      className={`inline-flex items-center gap-[2px] whitespace-nowrap rounded-full px-[6px] py-[2px] text-[10px] font-semibold leading-none tabular-nums ${
        up
          ? "bg-emerald-500/12 text-emerald-300"
          : "bg-rose-500/12 text-rose-300"
      }`}
      aria-label={`${up ? "ahead of" : "behind"} pace by ${abs}%`}
    >
      <span aria-hidden className="leading-none">{up ? "▲" : "▼"}</span>
      {display}%
    </span>
  );
}

/**
 * Compact Rank badge pinned to the far right of the bar, outside the three
 * period panels. Vertical stack: tiny 'Rank' label on top, medal + '#N'
 * + 'of M' muted on the baseline below. No delta pill — Rank doesn't have
 * a pro-rated target.
 */
function RankBadge({
  rank,
  total,
  me,
  flashing,
}: {
  rank: number;
  total: number;
  me: string;
  flashing: boolean;
}) {
  return (
    <div
      className="flex shrink-0 flex-col justify-center whitespace-nowrap px-4 py-1"
      style={{ borderLeft: "1px solid rgba(255,255,255,0.08)" }}
      title={`${me} · #${rank} of ${total} on today's leaderboard.`}
    >
      <span
        className="truncate text-[11px] font-medium leading-none text-white/55"
        style={{ letterSpacing: "0.02em" }}
      >
        Rank
      </span>
      <div
        className={`mt-1 flex items-center gap-1.5 transition-colors duration-500 ${
          flashing ? "drop-shadow-[0_0_8px_rgba(52,211,153,0.5)]" : ""
        }`}
      >
        <RankDot rank={rank} />
        <span className="text-[17px] font-semibold leading-none tabular-nums text-white">
          #{rank}
        </span>
        <span className="text-[11px] leading-none tabular-nums text-white/55">
          of {total}
        </span>
      </div>
      {/* Reserve the same row the metric cells use for their delta pill so
          Rank's value sits on the same baseline as every other value. */}
      <div className="mt-0.5 h-[14px]" aria-hidden />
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

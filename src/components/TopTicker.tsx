import { useEffect, useMemo, useRef, useState } from "react";
import { useCrm } from "../state/CrmContext";
import { partsET } from "../lib/format";
import { CURRENT_USER, SETTERS } from "../data/seed";
import { useMyDialsToday, type MyDialsState } from "../lib/dialerReport";
import { isObserved } from "../lib/dialerReportShape";

// Pro-rated base sizes used to seed the WTD / MTD values so they read
// plausibly at any time of day. There are no delta pills in the 5th-pass
// ticker, so these targets are only used to compute the initial seeds.
const MONTHLY_CASH_TARGET = 1_830_000;
const WEEKLY_CASH_TARGET = MONTHLY_CASH_TARGET / 4.33;

const WEEKLY_SHOW_TARGET = 25;
const MONTHLY_SHOW_TARGET = 100;

const DAILY_BOOKING_TARGET = 15;
const WEEKLY_BOOKING_TARGET = 75;
const MONTHLY_BOOKING_TARGET = 330;

// Seeded initial multipliers so values read plausibly at any time of day.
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
  | "outboundSetsToday"
  | "totalSetsToday"
  | "dialsToday"
  | "setsWtd"
  | "showedWtd"
  | "cashWtd"
  | "setsMtd"
  | "showedMtd"
  | "cashMtd"
  | "rankToday";

/** Shortened money: $5.3k, $244k, $1.2M. One decimal under 100k; none at
 *  100k or more; M with one decimal (trims .0). */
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
  title: string;
}

type PeriodId = "today" | "wtd" | "mtd";

interface Period {
  id: PeriodId;
  label: string;
  cells: MetricView[]; // three cells per panel
}

/** Period tag rendered on the left of each panel. Gradient background-clip
 *  text, with a faint matching drop-shadow glow at ~35% opacity. */
const PERIOD_TAG: Record<PeriodId, { text: string; from: string; to: string; shadow: string; tint: string }> = {
  today: {
    text: "TDY",
    from: "#C084FC",
    to: "#8B5CF6",
    shadow: "rgba(139,92,246,0.35)",
    tint: "linear-gradient(135deg, rgba(139,92,246,0.06) 0%, rgba(139,92,246,0) 65%)",
  },
  wtd: {
    text: "WTD",
    from: "#60A5FA",
    to: "#3B82F6",
    shadow: "rgba(59,130,246,0.35)",
    tint: "linear-gradient(135deg, rgba(59,130,246,0.06) 0%, rgba(59,130,246,0) 65%)",
  },
  mtd: {
    text: "MTD",
    from: "#6EE7B7",
    to: "#10B981",
    shadow: "rgba(16,185,129,0.35)",
    tint: "linear-gradient(135deg, rgba(16,185,129,0.06) 0%, rgba(16,185,129,0) 65%)",
  },
};

export function TopTicker() {
  const { state } = useCrm();

  const [cashWtd, setCashWtd] = useState(() =>
    Math.max(2500, Math.round(WEEKLY_CASH_TARGET * weekElapsedPct(new Date()) * INITIAL_DELTA.cashWtd)),
  );
  const [cashMtd, setCashMtd] = useState(() =>
    Math.max(10_000, Math.round(MONTHLY_CASH_TARGET * monthElapsedPct(new Date()) * INITIAL_DELTA.cashMtd)),
  );
  const [showedWtd, setShowedWtd] = useState(() =>
    Math.max(2, Math.round(WEEKLY_SHOW_TARGET * weekElapsedPct(new Date()) * INITIAL_DELTA.showedWtd)),
  );
  const [showedMtd, setShowedMtd] = useState(() =>
    Math.max(5, Math.round(MONTHLY_SHOW_TARGET * monthElapsedPct(new Date()) * INITIAL_DELTA.showedMtd)),
  );
  const [bookedToday, setBookedToday] = useState(() =>
    Math.max(4, Math.round(DAILY_BOOKING_TARGET * workdayElapsedPct(new Date()) * INITIAL_DELTA.bookedToday)),
  );
  const [bookedWtd, setBookedWtd] = useState(() =>
    Math.max(2, Math.round(WEEKLY_BOOKING_TARGET * weekElapsedPct(new Date()) * INITIAL_DELTA.bookedWtd)),
  );
  const [bookedMtd, setBookedMtd] = useState(() =>
    Math.max(10, Math.round(MONTHLY_BOOKING_TARGET * monthElapsedPct(new Date()) * INITIAL_DELTA.bookedMtd)),
  );
  // Outbound sets today: roughly 40% of total sets (what the setter booked
  // from outbound dials vs inbound opt-ins / warm callbacks).
  const [outboundSetsToday, setOutboundSetsToday] = useState(() =>
    Math.max(2, Math.round(Math.max(4, Math.round(DAILY_BOOKING_TARGET * workdayElapsedPct(new Date()) * INITIAL_DELTA.bookedToday)) * 0.4)),
  );
  // Dials today: the signed-in person's real dials from the GoFunnel dialer
  // (every other number in the bar is example data). "—" until it is known.
  const myDials = useMyDialsToday();
  const dialsToday =
    myDials.status === "ready" && isObserved(myDials.me.dials) ? Math.round(myDials.me.dials) : null;
  const [flashes, setFlashes] = useState<Record<TickerId, boolean>>({
    outboundSetsToday: false,
    totalSetsToday: false,
    dialsToday: false,
    setsWtd: false,
    showedWtd: false,
    cashWtd: false,
    setsMtd: false,
    showedMtd: false,
    cashMtd: false,
    rankToday: false,
  });

  const prevRankRef = useRef<number | null>(null);

  function flash(id: TickerId) {
    setFlashes((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      setFlashes((prev) => ({ ...prev, [id]: false }));
    }, 1200);
  }

  // Cash — bumps WTD and MTD by small plausible deals.
  useEffect(() => {
    const cashAmounts = [12_500, 18_000, 7_500, 24_000, 9_750];
    let i = 0;
    const t = window.setInterval(() => {
      const amount = cashAmounts[i % cashAmounts.length]!;
      i += 1;
      setCashWtd((v) => v + amount);
      setCashMtd((v) => v + amount);
      flash("cashWtd");
      flash("cashMtd");
    }, 38_000);
    return () => window.clearInterval(t);
  }, []);

  // Shows — one new 'showed' every ~42s during preview.
  useEffect(() => {
    const t = window.setInterval(() => {
      setShowedWtd((v) => v + 1);
      setShowedMtd((v) => v + 1);
      flash("showedWtd");
      flash("showedMtd");
    }, 42_000);
    return () => window.clearInterval(t);
  }, []);

  // Sets — one new booked call every ~55s, drops into total + outbound +
  // WTD / MTD at the usual mix.
  useEffect(() => {
    const t = window.setInterval(() => {
      setBookedToday((v) => v + 1);
      setBookedWtd((v) => v + 1);
      setBookedMtd((v) => v + 1);
      // Every other new set is outbound-sourced.
      if (Math.random() < 0.45) {
        setOutboundSetsToday((v) => v + 1);
        flash("outboundSetsToday");
      }
      flash("totalSetsToday");
      flash("setsWtd");
      flash("setsMtd");
    }, 55_000);
    return () => window.clearInterval(t);
  }, []);

  // Dials — flash once when the dialer's number goes up (not on first load).
  const lastDialsRef = useRef<number | null>(null);
  useEffect(() => {
    if (dialsToday === null) return;
    if (lastDialsRef.current !== null && dialsToday > lastDialsRef.current) flash("dialsToday");
    lastDialsRef.current = dialsToday;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialsToday]);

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

  const periods: Period[] = [
    {
      id: "today",
      label: "Today",
      cells: [
        {
          id: "outboundSetsToday",
          // 'Outbound Sets' / 'Total Sets' overflow the 1/3-of-panel cell
          // width at 1440px (grid-cols-3, px-3.5, 16px tag) at the spec's
          // 10px label font. Keep short labels; tooltip gives full context.
          subLabel: "Outbound",
          value: fmtCount(outboundSetsToday),
          title: `${outboundSetsToday} outbound sets today (sets booked from outbound dials).`,
        },
        {
          id: "totalSetsToday",
          subLabel: "Total",
          value: fmtCount(bookedToday),
          title: `${bookedToday} total sets today (outbound + inbound + callbacks).`,
        },
        {
          id: "dialsToday",
          subLabel: "Dials",
          value: dialsToday === null ? "—" : fmtCount(dialsToday),
          title: dialsTitle(myDials, dialsToday, me),
        },
      ],
    },
    {
      id: "wtd",
      label: "This Week",
      cells: [
        {
          id: "setsWtd",
          subLabel: "Sets",
          value: fmtCount(bookedWtd),
          title: `${bookedWtd} sets WTD.`,
        },
        {
          id: "showedWtd",
          subLabel: "Showed",
          value: fmtCount(showedWtd),
          title: `${showedWtd} shows WTD.`,
        },
        {
          id: "cashWtd",
          subLabel: "Cash",
          value: fmtMoney(cashWtd),
          title: `${fmtMoneyFull(cashWtd)} cash WTD.`,
        },
      ],
    },
    {
      id: "mtd",
      label: "MTD",
      cells: [
        {
          id: "setsMtd",
          subLabel: "Sets",
          value: fmtCount(bookedMtd),
          title: `${bookedMtd} sets MTD.`,
        },
        {
          id: "showedMtd",
          subLabel: "Showed",
          value: fmtCount(showedMtd),
          title: `${showedMtd} shows MTD.`,
        },
        {
          id: "cashMtd",
          subLabel: "Cash",
          value: fmtMoney(cashMtd),
          title: `${fmtMoneyFull(cashMtd)} cash MTD.`,
        },
      ],
    },
  ];

  // Container-based collapse: show all three panels only when the ticker
  // has enough room; otherwise just the Today panel. Trophy always shows
  // at the far right.
  const outerRef = useRef<HTMLDivElement | null>(null);
  const wide = useContainerWideEnough(outerRef, 760);
  const visiblePeriods = wide ? periods : periods.filter((p) => p.id === "today");

  return (
    <div
      ref={outerRef}
      aria-label="Team performance ticker (Dials from the dialer; the rest is example data)"
      className="relative flex min-w-0 flex-1 items-stretch overflow-hidden rounded-full border border-white/10 bg-white/[0.035] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]"
      style={{ height: "var(--toolbar-h, 44px)" }}
    >
      {visiblePeriods.map((p, i) => (
        <PeriodPanel
          key={p.id}
          period={p}
          flashes={flashes}
          hasLeftDivider={i > 0}
        />
      ))}
      <TrophyBadge rank={rank} total={totalSetters} me={me} flashing={flashes.rankToday} />
    </div>
  );
}

/** The Dials cell's tooltip: the real number and whose it is, or why there is none. */
function dialsTitle(state: MyDialsState, dials: number | null, me: string): string {
  if (state.status === "loading") return "Loading your dials today from the dialer…";
  if (state.status === "error") return `Dials today unavailable: ${state.message}`;
  if (dials === null) return state.me.why ?? "The dialer has not counted your dials yet.";
  return `${dials} ${dials === 1 ? "dial" : "dials"} today by ${me} (from the dialer).`;
}

function fmtMoneyFull(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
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
 * One of the period panels. Single row: a big gradient period tag on the
 * left (TDY / WTD / MTD), vertically centred, then three evenly-spaced
 * metric cells. Panel background carries a subtle tint in the tag's
 * colour (~6% opacity) so the eye groups the three metrics together.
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
  const tag = PERIOD_TAG[period.id];
  return (
    <div
      className="relative flex min-w-0 flex-1 items-center gap-4 px-2.5"
      style={{
        borderLeft: hasLeftDivider ? "1px solid rgba(255,255,255,0.08)" : undefined,
        background: tag.tint,
      }}
    >
      <span
        className="shrink-0 select-none whitespace-nowrap font-extrabold leading-none"
        style={{
          fontSize: 22,
          letterSpacing: "-0.02em",
          backgroundImage: `linear-gradient(135deg, ${tag.from} 0%, ${tag.to} 100%)`,
          WebkitBackgroundClip: "text",
          backgroundClip: "text",
          color: "transparent",
          WebkitTextFillColor: "transparent",
          filter: `drop-shadow(0 0 6px ${tag.shadow})`,
        }}
      >
        {tag.text}
      </span>
      <div className="grid min-w-0 flex-1 grid-cols-3 items-center gap-x-2">
        {period.cells.map((m) => (
          <MetricCell key={m.id} metric={m} flashing={flashes[m.id]} />
        ))}
      </div>
    </div>
  );
}

/**
 * One cell: 10px muted sub-label on top, 15px semibold tabular value below.
 * Tight line-heights (10 + 2 gap + 15 = 27px) so the stack sits comfortably
 * inside the ~40px toolbar-height bar with ~6-8px of breathing room each
 * side. No emerald flash — flash is a subtle white glow only.
 */
function MetricCell({ metric, flashing }: { metric: MetricView; flashing: boolean }) {
  return (
    <div className="flex min-w-0 flex-col leading-none" title={metric.title}>
      <span
        className="block w-full truncate text-[10px] font-medium leading-none text-white/50"
        style={{ letterSpacing: "0.02em" }}
      >
        {metric.subLabel}
      </span>
      <span
        className={`mt-[3px] block w-full truncate text-[15px] font-semibold leading-none tabular-nums text-white transition-[filter] duration-500 ${
          flashing ? "drop-shadow-[0_0_6px_rgba(255,255,255,0.4)]" : ""
        }`}
      >
        {metric.value}
      </span>
    </div>
  );
}

type MedalTier = "gold" | "silver" | "bronze";

function medalTier(rank: number): MedalTier {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  // Ranks 3 and below (3, 4, 5) all use bronze, per spec.
  return "bronze";
}

// Low-key circular medal palettes. Each is a diagonal two-stop metallic
// gradient with a 1px subtle ring and a 1px inset top highlight (no outer
// glow). `number` is the bold dark same-hue rank number centred inside.
const MEDAL_PALETTE: Record<MedalTier, { fill: string; ring: string; number: string }> = {
  gold: {
    fill: "linear-gradient(135deg, #FCD34D 0%, #D97706 100%)",
    ring: "0 0 0 1px rgba(146,64,14,0.5), inset 0 1px 0 rgba(255,255,255,0.45)",
    number: "#78350F",
  },
  silver: {
    fill: "linear-gradient(135deg, #E5E7EB 0%, #9CA3AF 100%)",
    ring: "0 0 0 1px rgba(71,85,105,0.5), inset 0 1px 0 rgba(255,255,255,0.55)",
    number: "#1E293B",
  },
  bronze: {
    fill: "linear-gradient(135deg, #F0B27A 0%, #B45309 100%)",
    ring: "0 0 0 1px rgba(120,53,15,0.55), inset 0 1px 0 rgba(255,255,255,0.4)",
    number: "#5A2A08",
  },
};

/**
 * Rank medal at the far right of the bar: a low-key circular badge (~27px)
 * vertically centred inside the ticker pill, with just the rank number in
 * the middle in a bold dark same-hue colour. Replaces the old trophy tile.
 * Ranks 1 / 2 / 3+ are gold / silver / bronze; a 1px inset white highlight
 * on top gives a subtle metallic edge, with no outer glow. Keeps the
 * existing "Rank #N of 5 (MTD cash)" tooltip and gentle hover scale.
 */
function TrophyBadge({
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
  const palette = MEDAL_PALETTE[medalTier(rank)];
  return (
    <div
      className="flex shrink-0 items-center justify-center pl-2.5 pr-3"
      style={{ borderLeft: "1px solid rgba(255,255,255,0.08)" }}
      title={`Rank #${rank} of ${total} (MTD cash) · ${me}`}
    >
      <div
        className={`relative flex items-center justify-center rounded-full transition-transform duration-200 hover:scale-[1.05] ${
          flashing ? "scale-[1.05]" : ""
        }`}
        style={{
          height: 27,
          width: 27,
          background: palette.fill,
          boxShadow: palette.ring,
        }}
        role="img"
        aria-label={`Rank ${rank} of ${total}`}
      >
        <span
          className="pointer-events-none select-none font-extrabold leading-none tabular-nums"
          style={{ fontSize: 12.5, color: palette.number, letterSpacing: "-0.02em" }}
        >
          {rank}
        </span>
      </div>
    </div>
  );
}

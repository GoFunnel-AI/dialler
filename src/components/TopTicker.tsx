import { useEffect, useMemo, useRef, useState } from "react";
import { useCrm } from "../state/CrmContext";
import { partsET } from "../lib/format";
import { CURRENT_USER, SETTERS } from "../data/seed";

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
  // Dials today for the signed-in setter: ~200-350 on a full workday, scaled
  // by the day elapsed. Boot value lands in Raff's 150-450 band.
  const [dialsToday, setDialsToday] = useState(() => {
    const avgDay = 280;
    return Math.max(45, Math.round(avgDay * workdayElapsedPct(new Date()) + 40));
  });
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

  // Dials — ticks up fast (power dialing pace): 1 dial every ~6s.
  useEffect(() => {
    const t = window.setInterval(() => {
      setDialsToday((v) => v + 1);
      flash("dialsToday");
    }, 6_000);
    return () => window.clearInterval(t);
  }, []);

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
          value: fmtCount(dialsToday),
          title: `${dialsToday} dials today by ${me}.`,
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
      aria-label="Team performance ticker (example data)"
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
      className="relative flex min-w-0 flex-1 items-center gap-2.5 px-3.5"
      style={{
        borderLeft: hasLeftDivider ? "1px solid rgba(255,255,255,0.08)" : undefined,
        background: tag.tint,
      }}
    >
      <span
        className="shrink-0 select-none whitespace-nowrap font-extrabold leading-none"
        style={{
          fontSize: 16,
          letterSpacing: "-0.01em",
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
      <div className="grid min-w-0 flex-1 grid-cols-3 items-center gap-x-3">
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

type TrophyTier = "gold" | "silver" | "bronze" | "neutral";

function trophyTier(rank: number): TrophyTier {
  if (rank === 1) return "gold";
  if (rank === 2) return "silver";
  if (rank === 3) return "bronze";
  return "neutral";
}

// Rounded-square trophy tile palettes. Each tile layers a top-left white
// radial sheen over a diagonal metallic gradient for a premium feel.
// `cup` is the colour of the trophy SVG, `text` is the rank number in the
// bowl. Shadow set includes a 1px coloured ring, a 1px inner-top highlight
// and a soft outer drop shadow in the same hue.
const TROPHY_PALETTE: Record<
  TrophyTier,
  { tile: string; glow: string; text: string; cup: string }
> = {
  gold: {
    tile: [
      "radial-gradient(120% 90% at 18% 15%, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0) 55%)",
      "linear-gradient(135deg, #FBBF24 0%, #F59E0B 55%, #EA580C 100%)",
    ].join(", "),
    glow: "0 0 0 1px rgba(180,83,9,0.55), inset 0 1px 0 rgba(255,255,255,0.45), 0 4px 12px -4px rgba(234,88,12,0.6)",
    text: "#7C2D12",
    cup: "#FFFFFF",
  },
  silver: {
    tile: [
      "radial-gradient(120% 90% at 18% 15%, rgba(255,255,255,0.55) 0%, rgba(255,255,255,0) 55%)",
      "linear-gradient(135deg, #CBD5E1 0%, #94A3B8 50%, #475569 100%)",
    ].join(", "),
    glow: "0 0 0 1px rgba(51,65,85,0.65), inset 0 1px 0 rgba(255,255,255,0.55), 0 4px 12px -4px rgba(71,85,105,0.5)",
    text: "#0F172A",
    // White cup on the darker silver tile so it reads as a silver trophy,
    // and the dark slate rank number inside the bowl sits clearly on the
    // white cup surface ("dark slate on silver", per spec).
    cup: "#FFFFFF",
  },
  bronze: {
    tile: [
      "radial-gradient(120% 90% at 18% 15%, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0) 55%)",
      "linear-gradient(135deg, #FDBA74 0%, #D97706 55%, #92400E 100%)",
    ].join(", "),
    glow: "0 0 0 1px rgba(120,53,15,0.6), inset 0 1px 0 rgba(255,255,255,0.4), 0 4px 12px -4px rgba(146,64,14,0.55)",
    text: "#431407",
    cup: "#FFFFFF",
  },
  neutral: {
    tile: [
      "radial-gradient(120% 90% at 18% 15%, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0) 55%)",
      "linear-gradient(135deg, rgba(255,255,255,0.14) 0%, rgba(255,255,255,0.06) 100%)",
    ].join(", "),
    glow: "0 0 0 1px rgba(255,255,255,0.2), inset 0 1px 0 rgba(255,255,255,0.3)",
    text: "rgba(255,255,255,0.9)",
    cup: "#FFFFFF",
  },
};

/**
 * Rank trophy badge at the far right of the bar. The tile is sized to the
 * toolbar height minus a 4px inset (2px top + 2px bottom) so the badge sits
 * comfortably inside the ticker pill. Metallic tile (gold / silver / bronze
 * / neutral) with a top-left radial sheen, holding an inline-SVG trophy cup
 * with the rank number in the bowl in bold same-hue text. Gentle hover
 * scale of 1.05 so the badge feels tappable.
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
  const palette = TROPHY_PALETTE[trophyTier(rank)];
  // 2-digit ranks are rare (team is 5) but keep a fallback. Bowl sits
  // slightly above the tile's geometric centre; pb nudges the flex-centred
  // number up into the bowl.
  const numSize = rank < 10 ? 12 : 10;
  return (
    <div
      className="flex shrink-0 items-center justify-center px-2"
      style={{ borderLeft: "1px solid rgba(255,255,255,0.08)" }}
      title={`Rank #${rank} of ${total} (MTD cash) · ${me}`}
    >
      <div
        className={`relative flex aspect-square items-center justify-center rounded-[10px] transition-transform duration-200 hover:scale-[1.05] ${
          flashing ? "scale-[1.05]" : ""
        }`}
        style={{
          height: "calc(var(--toolbar-h, 44px) - 4px)",
          background: palette.tile,
          boxShadow: palette.glow,
        }}
        role="img"
        aria-label={`Rank ${rank} of ${total}`}
      >
        <TrophySvg cupColor={palette.cup} />
        <span
          className="pointer-events-none absolute inset-0 flex items-center justify-center font-extrabold leading-none tabular-nums"
          style={{
            paddingBottom: "22%",
            fontSize: numSize,
            color: palette.text,
          }}
        >
          {rank}
        </span>
      </div>
    </div>
  );
}

/**
 * Inline trophy cup SVG — white body with curved handles (laurel-style)
 * either side, a stem and a base. The rank number goes inside the bowl in
 * dark same-hue bold. Styled to match the reference tile Raff attached.
 */
function TrophySvg({ cupColor }: { cupColor: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="78%"
      height="78%"
      fill="none"
      aria-hidden
      style={{ color: cupColor }}
    >
      {/* Left handle — soft curved laurel */}
      <path
        d="M7 6.5 C 3.5 6.5, 2.5 9, 3.5 11 C 4.3 12.6, 6 13, 7 13"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinecap="round"
        fill="none"
      />
      {/* Right handle */}
      <path
        d="M17 6.5 C 20.5 6.5, 21.5 9, 20.5 11 C 19.7 12.6, 18 13, 17 13"
        stroke="currentColor"
        strokeWidth={1.4}
        strokeLinecap="round"
        fill="none"
      />
      {/* Cup body — flat top, U-curve bottom */}
      <path
        d="M6.4 4 L17.6 4 L17.6 10 C 17.6 14.2, 15 15.4, 12 15.4 C 9 15.4, 6.4 14.2, 6.4 10 Z"
        fill="currentColor"
      />
      {/* Stem */}
      <rect x={10.6} y={15.3} width={2.8} height={2.6} fill="currentColor" />
      {/* Base */}
      <rect
        x={7.2}
        y={17.7}
        width={9.6}
        height={2.3}
        rx={1}
        fill="currentColor"
      />
    </svg>
  );
}

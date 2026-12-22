import { useEffect, useMemo, useRef, useState } from "react";
import { useCrm } from "../state/CrmContext";
import { tickerCounts } from "../lib/metrics";
import { useTeam } from "../state/TeamContext";
import { withNames } from "../lib/team";
import { useMyDialsToday, type MyDialsState } from "../lib/dialerReport";
import { isObserved } from "../lib/dialerReportShape";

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

  // Every number below comes from the saved sets (see tickerCounts), and
  // moves when anyone on the team books, marks a show or wins a deal.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(t);
  }, []);
  const counts = useMemo(() => tickerCounts(state, now), [state, now]);
  const {
    setsToday: bookedToday,
    outboundSetsToday,
    setsWtd: bookedWtd,
    setsMtd: bookedMtd,
    showedWtd,
    showedMtd,
    cashWtd,
    cashMtd,
  } = counts;
  // Dials today: the signed-in person's real dials from the GoFunnel dialer
  // (the sets, shows and cash are from the CRM). "—" until it is known.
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

  // Flash a number when it goes up (not on first load).
  const lastCountsRef = useRef<typeof counts | null>(null);
  useEffect(() => {
    const prev = lastCountsRef.current;
    lastCountsRef.current = counts;
    if (!prev) return;
    const pairs: [TickerId, number, number][] = [
      ["outboundSetsToday", prev.outboundSetsToday, counts.outboundSetsToday],
      ["totalSetsToday", prev.setsToday, counts.setsToday],
      ["setsWtd", prev.setsWtd, counts.setsWtd],
      ["setsMtd", prev.setsMtd, counts.setsMtd],
      ["showedWtd", prev.showedWtd, counts.showedWtd],
      ["showedMtd", prev.showedMtd, counts.showedMtd],
      ["cashWtd", prev.cashWtd, counts.cashWtd],
      ["cashMtd", prev.cashMtd, counts.cashMtd],
    ];
    for (const [id, before, after] of pairs) if (after > before) flash(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [counts]);

  // Dials — flash once when the dialer's number goes up (not on first load).
  const lastDialsRef = useRef<number | null>(null);
  useEffect(() => {
    if (dialsToday === null) return;
    if (lastDialsRef.current !== null && dialsToday > lastDialsRef.current) flash("dialsToday");
    lastDialsRef.current = dialsToday;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialsToday]);

  const me = state.session.signedInAs ?? "";
  const team = useTeam();
  // Ranked: the team's setters, plus anyone else who set a call today.
  const { rank, myCount, totalSetters } = useMemo(() => {
    const bySetter = counts.setsTodayBySetter;
    const ranked = withNames(team.setters, Object.keys(bySetter));
    const sorted = [...ranked].sort((a, b) => (bySetter[b] ?? 0) - (bySetter[a] ?? 0));
    const idx = sorted.indexOf(me);
    if (idx < 0) return { rank: null, myCount: 0, totalSetters: sorted.length };
    return { rank: idx + 1, myCount: bySetter[me] ?? 0, totalSetters: sorted.length };
  }, [counts, me, team.setters]);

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
          title: `${count(outboundSetsToday, "outbound set")} today (sets booked from outbound dials).`,
        },
        {
          id: "totalSetsToday",
          subLabel: "Total",
          value: fmtCount(bookedToday),
          title: `${count(bookedToday, "set")} today in total (outbound + inbound + callbacks).`,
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
          title: `${count(bookedWtd, "set")} WTD.`,
        },
        {
          id: "showedWtd",
          subLabel: "Showed",
          value: fmtCount(showedWtd),
          title: `${count(showedWtd, "show")} WTD.`,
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
          title: `${count(bookedMtd, "set")} MTD.`,
        },
        {
          id: "showedMtd",
          subLabel: "Showed",
          value: fmtCount(showedMtd),
          title: `${count(showedMtd, "show")} MTD.`,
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
      aria-label="Team performance ticker"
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
      {rank !== null && <TrophyBadge rank={rank} total={totalSetters} me={me} flashing={flashes.rankToday} />}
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
 * "Rank #N of M setters by sets today" tooltip and gentle hover scale.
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
      title={`Rank #${rank} of ${total} ${total === 1 ? "setter" : "setters"} by sets today · ${me}`}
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

/** "1 set", "3 sets". */
function count(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

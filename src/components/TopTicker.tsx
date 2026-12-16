import { useEffect, useMemo, useRef, useState } from "react";
import { useCrm } from "../state/CrmContext";
import { partsET } from "../lib/format";
import { CURRENT_USER, SETTERS } from "../data/seed";

// Example team cash target: $1.83M / month. Pro-rate for day and week.
const MONTHLY_CASH_TARGET = 1_830_000;
const WEEKLY_CASH_TARGET = MONTHLY_CASH_TARGET / 4.33; // ~$422,636
const DAILY_CASH_TARGET = MONTHLY_CASH_TARGET / 22; // ~$83,181 (22 workdays)

// Example show targets.
const DAILY_SHOW_TARGET = 5;
const WEEKLY_SHOW_TARGET = 25;
const MONTHLY_SHOW_TARGET = 100;

// Example $PBC target: cash collected per booked call.
const PBC_TARGET = 1_200;

// Example starting baselines so the strip is populated on first mount.
const BASE_CASH_TODAY = 14_250;
const BASE_CASH_WTD = 62_800;
const BASE_CASH_MTD = 238_400;
const BASE_SHOWED_TODAY = 6;
const BASE_SHOWED_WTD = 23;
const BASE_SHOWED_MTD = 71;
// Base booked calls today (used for $PBC).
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

type TickerVariant = "pace" | "rank";
type TickerTrend = "up" | "down" | "flat";

interface TickerItem {
  id: TickerId;
  label: string;
  display: string;
  trend: TickerTrend;
  variant: TickerVariant;
  title: string;
  highlight?: "gold";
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
    }, 900);
  }

  // Cash events fire on their own timer so the numbers tick up live without any toast.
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

  // Simulate periodic show + booked events so the strip stays alive.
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

  // Resolve the signed-in rep, then their position on today's leaderboard.
  const me = state.session.signedInAs ?? CURRENT_USER;
  const totalSetters = SETTERS.length;
  const { rank, myCount } = useMemo(() => {
    const counts: Record<string, number> = state.summit.counts ?? {};
    const sorted = [...SETTERS].sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));
    const idx = (sorted as readonly string[]).indexOf(me);
    if (idx < 0) {
      // Signed-in user isn't a setter (e.g. Raff as owner): fall back to a stable mid-pack example rank.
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
    // Light up the rank ticker whenever the signed-in rep's count changes.
    if (myCount > 0) flash("rankToday");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myCount, rank]);

  const pbc = bookedToday > 0 ? cashToday / bookedToday : 0;

  const items: TickerItem[] = [
    {
      id: "cashToday",
      label: "CASH TODAY",
      display: fmtMoney(cashToday),
      trend: cashToday >= DAILY_CASH_TARGET * dayE * 0.9 ? "up" : "down",
      variant: "pace",
      title: `${fmtMoneyFull(cashToday)} vs pro-rated daily target ${fmtMoneyFull(DAILY_CASH_TARGET * dayE)} (of ${fmtMoneyFull(DAILY_CASH_TARGET)} for the full workday).`,
    },
    {
      id: "cashWtd",
      label: "CASH WTD",
      display: fmtMoney(cashWtd),
      trend: cashWtd >= WEEKLY_CASH_TARGET * weekE * 0.9 ? "up" : "down",
      variant: "pace",
      title: `${fmtMoneyFull(cashWtd)} vs pro-rated WTD target ${fmtMoneyFull(WEEKLY_CASH_TARGET * weekE)} (of ${fmtMoneyFull(WEEKLY_CASH_TARGET)} for the full week).`,
    },
    {
      id: "cashMtd",
      label: "CASH MTD",
      display: fmtMoney(cashMtd),
      trend: cashMtd >= MONTHLY_CASH_TARGET * monthE * 0.9 ? "up" : "down",
      variant: "pace",
      title: `${fmtMoneyFull(cashMtd)} vs pro-rated MTD target ${fmtMoneyFull(MONTHLY_CASH_TARGET * monthE)} (of ${fmtMoneyFull(MONTHLY_CASH_TARGET)} for the full month).`,
    },
    {
      id: "showedToday",
      label: "SHOWED TODAY",
      display: fmtCount(showedToday),
      trend: showedToday >= DAILY_SHOW_TARGET * dayE * 0.9 ? "up" : "down",
      variant: "pace",
      title: `${showedToday} shows today vs pro-rated ${Math.round(DAILY_SHOW_TARGET * dayE)} (of ${DAILY_SHOW_TARGET} for the full workday).`,
    },
    {
      id: "showedWtd",
      label: "SHOWED WTD",
      display: fmtCount(showedWtd),
      trend: showedWtd >= WEEKLY_SHOW_TARGET * weekE * 0.9 ? "up" : "down",
      variant: "pace",
      title: `${showedWtd} shows WTD vs pro-rated ${Math.round(WEEKLY_SHOW_TARGET * weekE)} (of ${WEEKLY_SHOW_TARGET} for the full week).`,
    },
    {
      id: "showedMtd",
      label: "SHOWED MTD",
      display: fmtCount(showedMtd),
      trend: showedMtd >= MONTHLY_SHOW_TARGET * monthE * 0.9 ? "up" : "down",
      variant: "pace",
      title: `${showedMtd} shows MTD vs pro-rated ${Math.round(MONTHLY_SHOW_TARGET * monthE)} (of ${MONTHLY_SHOW_TARGET} for the full month).`,
    },
    {
      id: "pbc",
      label: "$PBC",
      display: fmtMoney(pbc),
      trend: pbc >= PBC_TARGET ? "up" : "down",
      variant: "pace",
      title: `Cash per booked call today: ${fmtMoneyFull(pbc)} = ${fmtMoneyFull(cashToday)} cash ÷ ${bookedToday} booked calls. Target ${fmtMoneyFull(PBC_TARGET)}/call.`,
    },
    {
      id: "rankToday",
      label: "RANK TODAY",
      display: `#${rank} / ${totalSetters}`,
      trend: rankMove,
      variant: "rank",
      title: `${me} · #${rank} of ${totalSetters} on today's leaderboard${rankMove !== "flat" ? ` (${rankMove === "up" ? "climbed" : "dropped"} since earlier today)` : ""}.`,
      highlight: rank === 1 ? "gold" : undefined,
    },
  ];

  // Short labels used when the available width is tight. The full labels drive
  // the `items` list; these are swapped in at narrower widths so all 8 cells
  // remain visible inside the amber border without any horizontal scrolling.
  const abbrevLabel: Record<TickerId, string> = {
    cashToday: "CASH TDY",
    cashWtd: "CASH WK",
    cashMtd: "CASH MO",
    showedToday: "SHOW TDY",
    showedWtd: "SHOW WK",
    showedMtd: "SHOW MO",
    pbc: "$PBC",
    rankToday: "RANK",
  };

  const outerRef = useRef<HTMLDivElement | null>(null);
  const measureRef = useRef<HTMLDivElement | null>(null);
  const measureAbbrevRef = useRef<HTMLDivElement | null>(null);
  const [scale, setScale] = useState<number>(1);
  const [abbreviated, setAbbreviated] = useState<boolean>(false);
  const [naturalWidth, setNaturalWidth] = useState<number>(0);

  useEffect(() => {
    const outer = outerRef.current;
    const measure = measureRef.current;
    const measureAbbrev = measureAbbrevRef.current;
    if (!outer || !measure || !measureAbbrev) return;
    const check = () => {
      const outerW = outer.clientWidth - 12; // subtract px-1.5 inner padding
      const natural = measure.scrollWidth;
      const naturalAbbrev = measureAbbrev.scrollWidth;
      if (natural <= outerW) {
        setAbbreviated(false);
        setNaturalWidth(natural);
        setScale(1);
      } else if (naturalAbbrev <= outerW) {
        setAbbreviated(true);
        setNaturalWidth(naturalAbbrev);
        setScale(1);
      } else {
        // Both forms overflow: show abbreviated labels and scale to fit.
        setAbbreviated(true);
        setNaturalWidth(naturalAbbrev);
        setScale(outerW / naturalAbbrev);
      }
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(outer);
    ro.observe(measure);
    ro.observe(measureAbbrev);
    return () => ro.disconnect();
  }, [items.length]);

  const displayItems: TickerItem[] = abbreviated
    ? items.map((it) => ({ ...it, label: abbrevLabel[it.id] ?? it.label }))
    : items;

  return (
    <div
      ref={outerRef}
      aria-label="Team performance ticker (example data)"
      className="group relative flex min-w-0 flex-1 items-stretch overflow-hidden rounded-md border border-amber-500/70 bg-black text-[11px] font-bold shadow-[inset_0_0_8px_rgba(249,115,22,0.18),0_0_6px_rgba(249,115,22,0.25)]"
    >
      {/* Off-flow measurers — mirror the non-scaled layouts (full + abbreviated)
          so scrollWidth reflects the minimum needed to fit all 8 items. */}
      <div
        ref={measureRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute left-0 top-0 flex items-stretch gap-2 whitespace-nowrap text-[11px] font-mono font-bold tracking-wider"
      >
        {items.map((item) => (
          <TickerCell key={`m-${item.id}`} item={item} flashing={false} />
        ))}
      </div>
      <div
        ref={measureAbbrevRef}
        aria-hidden="true"
        className="pointer-events-none invisible absolute left-0 top-0 flex items-stretch gap-2 whitespace-nowrap text-[11px] font-mono font-bold tracking-wider"
      >
        {items.map((item) => (
          <TickerCell
            key={`ma-${item.id}`}
            item={{ ...item, label: abbrevLabel[item.id] ?? item.label }}
            flashing={false}
          />
        ))}
      </div>

      <div className="relative flex min-w-0 flex-1 items-stretch overflow-hidden whitespace-nowrap px-1.5 py-1.5 font-mono tracking-wider">
        {scale < 1 && naturalWidth > 0 ? (
          <div
            className="flex items-stretch justify-between gap-2"
            style={{
              width: `${naturalWidth}px`,
              transform: `scale(${scale})`,
              transformOrigin: "left center",
            }}
          >
            {displayItems.map((item) => (
              <TickerCell key={item.id} item={item} flashing={flashes[item.id]} />
            ))}
          </div>
        ) : (
          <div className="flex w-full items-stretch justify-between gap-2">
            {displayItems.map((item) => (
              <TickerCell key={item.id} item={item} flashing={flashes[item.id]} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function TickerCell({ item, flashing }: { item: TickerItem; flashing: boolean }) {
  const isGold = item.highlight === "gold";
  const valueColor = isGold
    ? "text-amber-300"
    : item.trend === "up"
      ? "text-emerald-400"
      : item.trend === "down"
        ? "text-rose-400"
        : "text-slate-200";
  const arrow = item.trend === "up" ? "▲" : item.trend === "down" ? "▼" : "•";
  const arrowColor = isGold
    ? "text-amber-300"
    : item.trend === "up"
      ? "text-emerald-400"
      : item.trend === "down"
        ? "text-rose-400"
        : "text-slate-400";
  const glowClass = isGold
    ? "drop-shadow-[0_0_6px_rgba(251,191,36,0.9)]"
    : "drop-shadow-[0_0_6px_rgba(16,185,129,0.9)]";
  return (
    <span
      title={item.title}
      className={`inline-flex items-center gap-1.5 transition-shadow duration-300 ${flashing ? glowClass : ""} ${isGold ? glowClass : ""}`}
    >
      <span className="text-amber-200/90">{item.label}</span>
      <span className={`tabular-nums ${valueColor} ${flashing ? "animate-pulse" : ""}`}>{item.display}</span>
      <span className={arrowColor}>{arrow}</span>
    </span>
  );
}

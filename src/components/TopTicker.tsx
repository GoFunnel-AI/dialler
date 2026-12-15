import { useEffect, useMemo, useRef, useState } from "react";
import { useCrm } from "../state/CrmContext";
import { partsET } from "../lib/format";

// Example team cash target: $1.83M / month. Pro-rate for day and week.
const MONTHLY_CASH_TARGET = 1_830_000;
const WEEKLY_CASH_TARGET = MONTHLY_CASH_TARGET / 4.33; // ~$422,636
const DAILY_CASH_TARGET = MONTHLY_CASH_TARGET / 22; // ~$83,181 (22 workdays)

// Example show targets: 5 shows/week/setter × 5 setters.
const WEEKLY_SHOW_TARGET = 25;
const MONTHLY_SHOW_TARGET = 100;

// Example starting baselines so the strip is populated on first mount.
const BASE_CASH_TODAY = 14_250;
const BASE_CASH_WTD = 62_800;
const BASE_SHOWED_WTD = 23;
const BASE_SHOWED_MTD = 71;

type TickerId = "cashToday" | "cashWtd" | "showedWtd" | "showedMtd";

function fmtMoney(n: number): string {
  if (n >= 1000) return `$${(n / 1000).toFixed(n >= 10000 ? 1 : 2).replace(/\.0$/, "")}k`;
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
  const monIdx = ((partsETWeekdayIdx(now) + 6) % 7);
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

export function TopTicker() {
  const { state } = useCrm();
  const now = useMemo(() => new Date(), []);

  const [cashToday, setCashToday] = useState(BASE_CASH_TODAY);
  const [cashWtd, setCashWtd] = useState(BASE_CASH_WTD);
  const [showedWtd, setShowedWtd] = useState(BASE_SHOWED_WTD);
  const [showedMtd, setShowedMtd] = useState(BASE_SHOWED_MTD);
  const [flashes, setFlashes] = useState<Record<TickerId, boolean>>({
    cashToday: false,
    cashWtd: false,
    showedWtd: false,
    showedMtd: false,
  });

  const seenNtfRef = useRef<Set<string>>(new Set());
  const mountedRef = useRef(false);

  function flash(id: TickerId) {
    setFlashes((prev) => ({ ...prev, [id]: true }));
    window.setTimeout(() => {
      setFlashes((prev) => ({ ...prev, [id]: false }));
    }, 900);
  }

  useEffect(() => {
    if (!mountedRef.current) {
      for (const n of state.notifications) seenNtfRef.current.add(n.id);
      mountedRef.current = true;
      return;
    }
    for (const n of state.notifications) {
      if (seenNtfRef.current.has(n.id)) continue;
      seenNtfRef.current.add(n.id);
      if (n.kind === "money" && n.amount && n.amount > 0) {
        setCashToday((v) => v + n.amount!);
        setCashWtd((v) => v + n.amount!);
        flash("cashToday");
        flash("cashWtd");
      }
    }
  }, [state.notifications]);

  // Simulate a periodic "show completed" event so the right half of the strip feels alive.
  useEffect(() => {
    const t = window.setInterval(() => {
      setShowedWtd((v) => v + 1);
      setShowedMtd((v) => v + 1);
      flash("showedWtd");
      flash("showedMtd");
    }, 42_000);
    return () => window.clearInterval(t);
  }, []);

  const dayE = workdayElapsedPct(now);
  const weekE = weekElapsedPct(now);
  const monthE = monthElapsedPct(now);

  const items: Array<{
    id: TickerId;
    label: string;
    value: number;
    paceOk: boolean;
    display: string;
    title: string;
  }> = [
    {
      id: "cashToday",
      label: "CASH TODAY",
      value: cashToday,
      paceOk: cashToday >= DAILY_CASH_TARGET * dayE * 0.9,
      display: fmtMoney(cashToday),
      title: `${fmtMoneyFull(cashToday)} vs pro-rated daily target ${fmtMoneyFull(DAILY_CASH_TARGET * dayE)} (of ${fmtMoneyFull(DAILY_CASH_TARGET)} for the full workday)`,
    },
    {
      id: "cashWtd",
      label: "CASH WTD",
      value: cashWtd,
      paceOk: cashWtd >= WEEKLY_CASH_TARGET * weekE * 0.9,
      display: fmtMoney(cashWtd),
      title: `${fmtMoneyFull(cashWtd)} vs pro-rated WTD target ${fmtMoneyFull(WEEKLY_CASH_TARGET * weekE)} (of ${fmtMoneyFull(WEEKLY_CASH_TARGET)} for the full week)`,
    },
    {
      id: "showedWtd",
      label: "SHOWED WTD",
      value: showedWtd,
      paceOk: showedWtd >= WEEKLY_SHOW_TARGET * weekE * 0.9,
      display: fmtCount(showedWtd),
      title: `${showedWtd} shows WTD vs pro-rated ${Math.round(WEEKLY_SHOW_TARGET * weekE)} (of ${WEEKLY_SHOW_TARGET} for the full week)`,
    },
    {
      id: "showedMtd",
      label: "SHOWED MTD",
      value: showedMtd,
      paceOk: showedMtd >= MONTHLY_SHOW_TARGET * monthE * 0.9,
      display: fmtCount(showedMtd),
      title: `${showedMtd} shows MTD vs pro-rated ${Math.round(MONTHLY_SHOW_TARGET * monthE)} (of ${MONTHLY_SHOW_TARGET} for the full month)`,
    },
  ];

  const outerRef = useRef<HTMLDivElement | null>(null);
  const innerRef = useRef<HTMLDivElement | null>(null);
  const [marquee, setMarquee] = useState(false);

  useEffect(() => {
    const outer = outerRef.current;
    const inner = innerRef.current;
    if (!outer || !inner) return;
    const check = () => {
      const needed = inner.scrollWidth / 2 + 24;
      setMarquee(needed > outer.clientWidth);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(outer);
    ro.observe(inner);
    return () => ro.disconnect();
  }, [items.length]);

  return (
    <div
      ref={outerRef}
      aria-label="Team performance ticker (example data)"
      className="relative flex min-w-0 max-w-[640px] flex-1 items-stretch overflow-hidden rounded-md border border-amber-500/70 bg-black text-[11px] font-bold shadow-[inset_0_0_8px_rgba(249,115,22,0.18),0_0_6px_rgba(249,115,22,0.25)]"
    >
      <div className="relative flex min-w-0 flex-1 items-stretch overflow-hidden whitespace-nowrap px-3 py-1.5 font-mono tracking-wider">
        <div
          ref={innerRef}
          className={`flex items-stretch gap-4 ${marquee ? "ticker-marquee" : ""}`}
          style={{ willChange: marquee ? "transform" : undefined }}
        >
          <div className="flex shrink-0 items-stretch gap-4">
            {items.map((item) => (
              <TickerCell key={item.id} item={item} flashing={flashes[item.id]} />
            ))}
          </div>
          <div className={`flex shrink-0 items-stretch gap-4 ${marquee ? "ml-4" : "hidden"}`} aria-hidden="true">
            {items.map((item) => (
              <TickerCell key={`dup-${item.id}`} item={item} flashing={false} />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function TickerCell({
  item,
  flashing,
}: {
  item: {
    id: TickerId;
    label: string;
    value: number;
    paceOk: boolean;
    display: string;
    title: string;
  };
  flashing: boolean;
}) {
  const color = item.paceOk ? "text-emerald-400" : "text-rose-400";
  const arrow = item.paceOk ? "▲" : "▼";
  return (
    <span
      title={item.title}
      className={`inline-flex items-center gap-1.5 transition-shadow duration-300 ${flashing ? "drop-shadow-[0_0_6px_rgba(16,185,129,0.9)]" : ""}`}
    >
      <span className="text-amber-200/90">{item.label}</span>
      <span className={`tabular-nums ${color} ${flashing ? "animate-pulse" : ""}`}>{item.display}</span>
      <span className={color}>{arrow}</span>
    </span>
  );
}

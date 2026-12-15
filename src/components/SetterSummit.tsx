import { useEffect, useMemo, useRef, useState } from "react";
import { Crown, Flame, Trophy, X } from "lucide-react";
import { SETTERS } from "../data/seed";
import { useCrm } from "../state/CrmContext";

const CLIMBER_PALETTE: Record<(typeof SETTERS)[number], string> = {
  "James Boon": "#0a84ff",
  "Natalie Borovska": "#ff9f0a",
  "Junior Samuels": "#30d158",
  "David Pedzai": "#bf5af2",
  Hamza: "#ff453a",
};

const COMPACT_W = 320;
const COMPACT_H = 190;
const EXPANDED_W = 540;
const EXPANDED_H = 420;

interface FloatToken {
  id: number;
  setter: string;
  kind: "plus" | "overtake" | "first" | "summit" | "streak";
  label: string;
}

/** Pixel-art mountain scene with named climbers. */
export function SetterSummit() {
  const { state, logSummitSet } = useCrm();
  const summit = state.summit;
  const [expanded, setExpanded] = useState(false);
  const [tokens, setTokens] = useState<FloatToken[]>([]);
  const prevCountsRef = useRef<Record<string, number>>({ ...summit.counts });
  const prevLeaderRef = useRef<string | null>(null);
  const tokenIdRef = useRef(1);

  const reduced = usePrefersReducedMotion();

  const ranked = useMemo(() => {
    return [...SETTERS]
      .map((s) => ({
        name: s,
        count: summit.counts[s] ?? 0,
        streak: summit.streak[s] ?? 0,
      }))
      .sort((a, b) => b.count - a.count);
  }, [summit.counts, summit.streak]);

  const leader = ranked[0]?.count ? ranked[0].name : null;

  // Detect booking deltas → spawn tokens + special moments.
  useEffect(() => {
    const prev = prevCountsRef.current;
    const prevLeader = prevLeaderRef.current;
    const nextTokens: FloatToken[] = [];
    for (const setter of SETTERS) {
      const before = prev[setter] ?? 0;
      const after = summit.counts[setter] ?? 0;
      if (after > before) {
        nextTokens.push({ id: tokenIdRef.current++, setter, kind: "plus", label: "+1" });
        const streak = summit.streak[setter] ?? 0;
        if (streak === 3) {
          nextTokens.push({ id: tokenIdRef.current++, setter, kind: "streak", label: "On fire · 3 in an hour" });
        }
        if (after >= summit.dailyTarget) {
          nextTokens.push({ id: tokenIdRef.current++, setter, kind: "summit", label: `${setter.split(" ")[0]} hit the summit` });
        }
      }
    }
    if (leader && leader !== prevLeader && prevLeader) {
      nextTokens.push({
        id: tokenIdRef.current++,
        setter: leader,
        kind: "first",
        label: `${leader.split(" ")[0]} takes 1st place!`,
      });
    }
    if (leader && leader !== prevLeader && !prevLeader) {
      // first mount, no toast
    }
    if (nextTokens.length) {
      setTokens((prevTokens) => [...prevTokens, ...nextTokens]);
      const ids = nextTokens.map((t) => t.id);
      window.setTimeout(() => {
        setTokens((prevTokens) => prevTokens.filter((t) => !ids.includes(t.id)));
      }, 3200);
    }
    prevCountsRef.current = { ...summit.counts };
    prevLeaderRef.current = leader;
  }, [summit.counts, summit.streak, summit.dailyTarget, leader]);

  // Demo ticker: simulate bookings once every 20s to one of the setters.
  useEffect(() => {
    const interval = window.setInterval(() => {
      const pool = SETTERS.filter((s) => (state.summit.counts[s] ?? 0) < state.summit.dailyTarget + 2);
      if (pool.length === 0) return;
      // Slightly favor whoever is trailing to make the race visibly swap places.
      const weighted: string[] = [];
      for (const s of pool) {
        const count = state.summit.counts[s] ?? 0;
        const weight = Math.max(1, state.summit.dailyTarget + 2 - count);
        for (let i = 0; i < weight; i++) weighted.push(s);
      }
      const setter = weighted[Math.floor(Math.random() * weighted.length)]!;
      logSummitSet(setter, undefined);
    }, 20_000);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const w = expanded ? EXPANDED_W : COMPACT_W;
  const h = expanded ? EXPANDED_H : COMPACT_H;

  return (
    <>
      <div
        className="pointer-events-auto fixed right-4 top-[72px] z-50 select-none rounded-2xl text-[11px] text-white shadow-2xl"
        style={{
          width: w,
          background: "rgba(14,14,18,0.55)",
          backdropFilter: "blur(24px) saturate(140%)",
          WebkitBackdropFilter: "blur(24px) saturate(140%)",
          border: "1px solid rgba(255,255,255,0.08)",
          boxShadow: "0 24px 60px -24px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.06)",
        }}
      >
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="flex w-full items-center gap-2 px-3 py-2 text-left"
        >
          <Trophy size={14} className="text-amber-300" />
          <span className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-300">Setter Summit</span>
          {leader && (
            <span className="ml-auto flex items-center gap-1 rounded-full bg-amber-300/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
              <Crown size={10} /> {leader.split(" ")[0]}
            </span>
          )}
        </button>
        <MountainScene
          width={w}
          height={h - 32 - (expanded ? 110 : 0)}
          ranked={ranked}
          target={summit.dailyTarget}
          leader={leader}
          streaks={summit.streak}
          tokens={tokens}
          reduced={reduced}
        />
        {expanded && (
          <div className="px-3 pb-3 pt-2">
            <ul className="divide-y divide-white/5 overflow-hidden rounded-lg border border-white/5 bg-black/20">
              {ranked.map((row, idx) => (
                <li key={row.name} className="flex items-center gap-2 px-2 py-1.5">
                  <span className="w-5 text-right text-[11px] text-slate-500">{idx + 1}.</span>
                  <span className="h-2 w-2 rounded-sm" style={{ background: CLIMBER_PALETTE[row.name as keyof typeof CLIMBER_PALETTE] }} />
                  <span className="min-w-0 flex-1 truncate font-semibold">{row.name}</span>
                  {row.streak >= 3 && <Flame size={10} className="text-orange-400" />}
                  <span className="text-slate-300">
                    {row.count}
                    <span className="text-slate-500"> / {summit.dailyTarget}</span>
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[10px] text-slate-500">
              Example data. Climb = sets booked today / daily target. Summit flag = target hit.
            </p>
          </div>
        )}
        {expanded && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(false);
            }}
            className="absolute right-2 top-2 rounded-full bg-white/5 p-1 text-slate-300 hover:text-white"
            aria-label="Collapse"
          >
            <X size={12} />
          </button>
        )}
      </div>
    </>
  );
}

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false,
  );
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const mql = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handler = (e: MediaQueryListEvent) => setReduced(e.matches);
    mql.addEventListener?.("change", handler);
    return () => mql.removeEventListener?.("change", handler);
  }, []);
  return reduced;
}

interface MountainProps {
  width: number;
  height: number;
  ranked: { name: string; count: number; streak: number }[];
  target: number;
  leader: string | null;
  streaks: Record<string, number>;
  tokens: FloatToken[];
  reduced: boolean;
}

/** Pixel-art mountain rendered with shape-rendering: crispEdges SVG rects. */
function MountainScene({ width, height, ranked, target, leader, streaks, tokens, reduced }: MountainProps) {
  // All climbers positioned along a diagonal "rope" from bottom-left area to the summit near top-right.
  // Progress (0..1) maps to (x,y) along the path.
  const H = height;
  const W = width;
  const topMargin = 14;
  const bottomMargin = 18;
  const pathStartX = W * 0.22;
  const pathStartY = H - bottomMargin;
  const pathEndX = W * 0.72;
  const pathEndY = topMargin + 6;

  const project = (p: number) => {
    const t = Math.min(1, Math.max(0, p));
    return {
      x: pathStartX + (pathEndX - pathStartX) * t,
      y: pathStartY + (pathEndY - pathStartY) * t,
    };
  };

  return (
    <div
      className="relative overflow-hidden"
      style={{
        width: W,
        height: H,
        imageRendering: "pixelated",
      }}
    >
      {/* Pixel sky gradient (manual bands to feel pixelated). */}
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        shapeRendering="crispEdges"
        style={{ position: "absolute", inset: 0 }}
      >
        <defs>
          <linearGradient id="sunset" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#ff5f1f" />
            <stop offset="55%" stopColor="#ff8b2a" />
            <stop offset="100%" stopColor="#ffb64f" />
          </linearGradient>
        </defs>
        {/* Sky band */}
        <rect x="0" y="0" width={W} height={H * 0.55} fill="url(#sunset)" />
        {/* Sun */}
        <circle cx={W * 0.82} cy={H * 0.48} r={Math.max(8, H * 0.09)} fill="#fff1a8" />
        {/* Distant blue ridge */}
        <polygon
          points={`0,${H * 0.55} ${W * 0.22},${H * 0.3} ${W * 0.35},${H * 0.45} ${W * 0.55},${H * 0.2} ${W * 0.74},${H * 0.42} ${W * 0.9},${H * 0.28} ${W},${H * 0.4} ${W},${H * 0.6} 0,${H * 0.6}`}
          fill="#58a4d1"
          opacity={0.85}
        />
        {/* Main mountain (dark brown/gray) */}
        <polygon
          points={`${W * -0.05},${H} ${W * 0.08},${H * 0.75} ${W * 0.18},${H * 0.55} ${W * 0.3},${H * 0.4} ${W * 0.42},${H * 0.22} ${W * 0.55},${H * 0.08} ${W * 0.7},${H * 0.3} ${W * 0.85},${H * 0.55} ${W * 1.05},${H}`}
          fill="#413036"
        />
        {/* Lit face */}
        <polygon
          points={`${W * 0.18},${H * 0.55} ${W * 0.3},${H * 0.4} ${W * 0.42},${H * 0.22} ${W * 0.55},${H * 0.08} ${W * 0.46},${H * 0.3} ${W * 0.38},${H * 0.45} ${W * 0.3},${H * 0.6} ${W * 0.22},${H * 0.75}`}
          fill="#c66c3b"
        />
        {/* Snow cap */}
        <polygon
          points={`${W * 0.48},${H * 0.18} ${W * 0.55},${H * 0.08} ${W * 0.62},${H * 0.2} ${W * 0.58},${H * 0.2} ${W * 0.55},${H * 0.13} ${W * 0.51},${H * 0.2}`}
          fill="#f6f4f1"
        />
        {/* Cloud puffs near snow cap */}
        <g fill="#eef2f6" opacity={0.9}>
          <rect x={W * 0.38} y={H * 0.26} width={W * 0.06} height={H * 0.03} />
          <rect x={W * 0.44} y={H * 0.24} width={W * 0.08} height={H * 0.03} />
          <rect x={W * 0.52} y={H * 0.27} width={W * 0.06} height={H * 0.03} />
        </g>
        {/* Rope (dashed pixel line from base to summit) */}
        <line
          x1={pathStartX}
          y1={pathStartY}
          x2={pathEndX}
          y2={pathEndY}
          stroke="#2a1f1a"
          strokeWidth={2}
          strokeDasharray="3 3"
        />
        {/* Pine tree silhouettes along the bottom */}
        <g fill="#0f1a1a">
          {Array.from({ length: Math.max(6, Math.floor(W / 40)) }, (_, i) => {
            const cx = (i + 0.5) * (W / Math.max(6, Math.floor(W / 40)));
            const hSize = 14 + ((i * 7) % 5);
            return (
              <polygon
                key={i}
                points={`${cx - hSize * 0.5},${H - 2} ${cx},${H - hSize} ${cx + hSize * 0.5},${H - 2}`}
              />
            );
          })}
          <rect x={0} y={H - 4} width={W} height={4} />
        </g>
        {/* Summit flag at mountaintop */}
        <g shapeRendering="crispEdges">
          <rect x={W * 0.552} y={H * 0.04} width={1.5} height={H * 0.06} fill="#2a1f1a" />
          <polygon
            points={`${W * 0.555},${H * 0.045} ${W * 0.6},${H * 0.07} ${W * 0.555},${H * 0.085}`}
            fill="#ff375f"
          />
        </g>
      </svg>

      {/* Climbers rendered as layered absolutely-positioned pixel sprites */}
      {ranked.map((row) => {
        const progress = row.count / target;
        const pos = project(progress);
        const color = CLIMBER_PALETTE[row.name as keyof typeof CLIMBER_PALETTE] ?? "#fff";
        const isLeader = row.name === leader;
        const streak = streaks[row.name] ?? 0;
        return (
          <div
            key={row.name}
            className={`absolute ${reduced ? "" : "transition-[left,top] duration-700 ease-out"}`}
            style={{ left: pos.x - 6, top: pos.y - 14 }}
          >
            <PixelClimber color={color} streak={streak} isLeader={isLeader} />
            <div
              className="absolute left-4 top-2 rounded-sm bg-black/55 px-1 py-[1px] text-[9px] font-semibold leading-tight"
              style={{ color }}
            >
              {row.name.split(" ")[0]} ({row.count})
            </div>
          </div>
        );
      })}

      {/* Floating tokens (+1, First, etc) */}
      <div className="pointer-events-none absolute inset-0">
        {tokens.map((tk) => {
          const target = ranked.find((r) => r.name === tk.setter);
          if (!target) return null;
          const projectedPos = project(Math.max(0, target.count - 1) / 10);
          return (
            <Token
              key={tk.id}
              token={tk}
              x={projectedPos.x}
              y={projectedPos.y - 20}
              reduced={reduced}
            />
          );
        })}
      </div>
    </div>
  );
}

function PixelClimber({ color, streak, isLeader }: { color: string; streak: number; isLeader: boolean }) {
  const px = 2;
  // 6x8 pixel climber: head + body + arms
  return (
    <svg
      width={px * 7}
      height={px * 10}
      viewBox="0 0 7 10"
      shapeRendering="crispEdges"
      style={{ filter: isLeader ? "drop-shadow(0 0 3px #ffd60a)" : undefined }}
    >
      {/* crown for leader */}
      {isLeader && <rect x={2} y={0} width={3} height={1} fill="#ffd60a" />}
      {/* head */}
      <rect x={2} y={1} width={3} height={2} fill="#f4c7a1" />
      {/* body */}
      <rect x={2} y={3} width={3} height={3} fill={color} />
      {/* arms */}
      <rect x={1} y={3} width={1} height={2} fill={color} />
      <rect x={5} y={4} width={1} height={2} fill={color} />
      {/* legs */}
      <rect x={2} y={6} width={1} height={3} fill="#2a1f1a" />
      <rect x={4} y={6} width={1} height={3} fill="#2a1f1a" />
      {/* feet */}
      <rect x={1} y={9} width={2} height={1} fill="#1a1115" />
      <rect x={4} y={9} width={2} height={1} fill="#1a1115" />
      {/* fire streak indicator */}
      {streak >= 3 && (
        <>
          <rect x={1} y={0} width={1} height={1} fill="#ff6b00" />
          <rect x={5} y={0} width={1} height={1} fill="#ff9f0a" />
        </>
      )}
    </svg>
  );
}

function Token({
  token,
  x,
  y,
  reduced,
}: {
  token: FloatToken;
  x: number;
  y: number;
  reduced: boolean;
}) {
  const palette = tokenPalette(token.kind);
  const animation = reduced
    ? undefined
    : token.kind === "plus"
      ? "ls-summit-plus 1.1s ease-out forwards"
      : "ls-summit-float 2.4s ease-out forwards";
  return (
    <div
      className="absolute rounded-md px-1.5 py-[2px] text-[10px] font-semibold leading-tight shadow-md"
      style={{
        left: x,
        top: y,
        background: palette.bg,
        color: palette.fg,
        border: `1px solid ${palette.border}`,
        whiteSpace: "nowrap",
        animation,
      }}
    >
      {token.label}
    </div>
  );
}

function tokenPalette(kind: FloatToken["kind"]): { bg: string; fg: string; border: string } {
  if (kind === "plus") return { bg: "rgba(48, 209, 88, 0.95)", fg: "#0a1b0a", border: "#3bf07b" };
  if (kind === "first") return { bg: "rgba(255, 214, 10, 0.95)", fg: "#1a1200", border: "#ffd60a" };
  if (kind === "summit") return { bg: "rgba(255, 55, 95, 0.95)", fg: "#1a0008", border: "#ff6b7d" };
  if (kind === "streak") return { bg: "rgba(255, 107, 0, 0.95)", fg: "#1a0a00", border: "#ffb864" };
  return { bg: "rgba(10, 132, 255, 0.95)", fg: "#02101f", border: "#64d2ff" };
}

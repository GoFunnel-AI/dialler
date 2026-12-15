import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Crown, Flame, Trophy, X } from "lucide-react";
import { SETTERS } from "../data/seed";
import { useCrm } from "../state/CrmContext";

/**
 * Setter Summit — an event-triggered pixel-art climbing race popup.
 *
 * It is HIDDEN by default. A popup slides in top-right only when an event fires:
 *   - booking: a setter climbs +1
 *   - overtake: a setter passes another (kick animation + "X overtakes Y!")
 *   - first: a setter takes 1st place (crown transfer + kick)
 *
 * Events are queued and cycled through in the same popup (never stacked), each
 * held for ~5.5s so the standings stay readable. After the last event the popup
 * auto-dismisses. Clicking the popup expands to the full leaderboard.
 *
 * All motion respects prefers-reduced-motion (handled by CSS media query).
 */

const CLIMBER_PALETTE: Record<string, string> = {
  "James Boon": "#0a84ff",
  "Natalie Borovska": "#ff9f0a",
  "Junior Samuels": "#30d158",
  "David Pedzai": "#bf5af2",
  Hamza: "#ff453a",
};

const CLIMBER_HELMET: Record<string, string> = {
  "James Boon": "#5ac8fa",
  "Natalie Borovska": "#ffd60a",
  "Junior Samuels": "#5df5a8",
  "David Pedzai": "#d8b4ff",
  Hamza: "#ff7f7a",
};

const HOLD_MS = 5500;
const DEMO_INTERVAL_MS = 15_000;
const DEMO_FIRST_DELAY_MS = 4_000;

type PopupEvent =
  | { id: number; kind: "booking"; setter: string; count: number }
  | { id: number; kind: "overtake"; setter: string; overtaken: string; count: number }
  | { id: number; kind: "first"; setter: string; previous: string | null; count: number };

interface RankedRow {
  name: string;
  count: number;
  streak: number;
}

export function SetterSummit() {
  const { state, logSummitSet } = useCrm();
  const summit = state.summit;

  const [queue, setQueue] = useState<PopupEvent[]>([]);
  const [visible, setVisible] = useState(false);
  const [exiting, setExiting] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const eventIdRef = useRef(1);
  const prevCountsRef = useRef<Record<string, number> | null>(null);
  const prevRankingRef = useRef<string[] | null>(null);
  const advanceRef = useRef<number | null>(null);

  const ranked = useMemo(() => computeRanked(summit.counts, summit.streak), [summit.counts, summit.streak]);
  const leader = ranked[0]?.count ? ranked[0].name : null;

  const enqueue = useCallback((events: PopupEvent[]) => {
    if (!events.length) return;
    setExiting(false);
    setVisible(true);
    setQueue((q) => [...q, ...events]);
  }, []);

  useEffect(() => {
    const prev = prevCountsRef.current;
    const prevRanking = prevRankingRef.current;
    if (!prev || !prevRanking) {
      prevCountsRef.current = { ...summit.counts };
      prevRankingRef.current = rankedOrder(summit.counts);
      return;
    }
    const newEvents: PopupEvent[] = [];
    for (const setter of SETTERS) {
      const before = prev[setter] ?? 0;
      const after = summit.counts[setter] ?? 0;
      if (after > before) {
        newEvents.push({ id: eventIdRef.current++, kind: "booking", setter, count: after });
      }
    }
    const newRanking = rankedOrder(summit.counts);
    for (const s of SETTERS) {
      const beforeIdx = prevRanking.indexOf(s);
      const afterIdx = newRanking.indexOf(s);
      if (beforeIdx === -1 || afterIdx === -1) continue;
      if (afterIdx < beforeIdx) {
        const overtaken = newRanking[afterIdx + 1];
        if (!overtaken) continue;
        if (afterIdx === 0) {
          newEvents.push({
            id: eventIdRef.current++,
            kind: "first",
            setter: s,
            previous: overtaken,
            count: summit.counts[s] ?? 0,
          });
        } else {
          newEvents.push({
            id: eventIdRef.current++,
            kind: "overtake",
            setter: s,
            overtaken,
            count: summit.counts[s] ?? 0,
          });
        }
      }
    }
    enqueue(newEvents);
    prevCountsRef.current = { ...summit.counts };
    prevRankingRef.current = newRanking;
  }, [summit.counts, enqueue]);

  const current = queue[0] ?? null;

  useEffect(() => {
    if (!current) return;
    if (advanceRef.current) window.clearTimeout(advanceRef.current);
    advanceRef.current = window.setTimeout(() => {
      setQueue((q) => {
        if (q.length <= 1) {
          setExiting(true);
          window.setTimeout(() => {
            setQueue([]);
            setVisible(false);
            setExiting(false);
            setExpanded(false);
          }, 240);
          return q;
        }
        return q.slice(1);
      });
    }, HOLD_MS);
    return () => {
      if (advanceRef.current) window.clearTimeout(advanceRef.current);
    };
  }, [current?.id]);

  useEffect(() => {
    const fire = () => {
      const target = state.summit.dailyTarget;
      const pool = SETTERS.filter((s) => (state.summit.counts[s] ?? 0) < target + 3);
      if (pool.length === 0) return;
      const weighted: string[] = [];
      for (const s of pool) {
        const count = state.summit.counts[s] ?? 0;
        const weight = Math.max(1, target + 2 - count);
        for (let i = 0; i < weight; i++) weighted.push(s);
      }
      const setter = weighted[Math.floor(Math.random() * weighted.length)]!;
      logSummitSet(setter, undefined);
    };
    const first = window.setTimeout(fire, DEMO_FIRST_DELAY_MS);
    const interval = window.setInterval(fire, DEMO_INTERVAL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!visible || !current) return null;

  const W = expanded ? 520 : 316;
  const sceneH = expanded ? 300 : 210;

  return (
    <div
      className={`pointer-events-auto fixed right-4 top-[72px] z-50 select-none rounded-2xl text-[11px] text-white shadow-2xl ${
        exiting ? "ls-summit-exit" : "ls-summit-enter"
      }`}
      role="status"
      aria-live="polite"
      onClick={() => setExpanded((v) => !v)}
      style={{
        width: W,
        background: "rgba(14,14,18,0.6)",
        backdropFilter: "blur(24px) saturate(140%)",
        WebkitBackdropFilter: "blur(24px) saturate(140%)",
        border: "1px solid rgba(255,255,255,0.08)",
        boxShadow: "0 24px 60px -24px rgba(0,0,0,0.65), inset 0 1px 0 rgba(255,255,255,0.06)",
        animationDuration: "260ms",
        animationFillMode: "both",
        cursor: "pointer",
      }}
    >
      <div className="flex items-center gap-2 px-3 py-2">
        <Trophy size={13} className="text-amber-300" />
        <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-300">Setter Summit</span>
        {leader && current && (
          <span className="flex items-center gap-1 rounded-full bg-amber-300/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
            <Crown size={10} /> {leader.split(" ")[0]}
          </span>
        )}
        {queue.length > 1 && (
          <span className="rounded-full bg-white/10 px-1.5 py-0.5 text-[9px] font-semibold text-slate-300">
            +{queue.length - 1}
          </span>
        )}
        <span className="ml-auto text-[9px] text-slate-500">{expanded ? "click to collapse" : "click to expand"}</span>
        {expanded && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setExpanded(false);
            }}
            className="rounded-full bg-white/5 p-1 text-slate-300 hover:text-white"
            aria-label="Collapse"
          >
            <X size={10} />
          </button>
        )}
      </div>
      {current && (
        <MountainScene
          width={W}
          height={sceneH}
          ranked={ranked}
          target={summit.dailyTarget}
          leader={leader}
          event={current}
        />
      )}
      {current && <EventToast event={current} />}
      {expanded && (
        <div className="px-3 pb-3 pt-2">
          <ul className="divide-y divide-white/5 overflow-hidden rounded-lg border border-white/5 bg-black/20">
            {ranked.map((row, idx) => (
              <li key={row.name} className="flex items-center gap-2 px-2 py-1.5">
                <span className="w-5 text-right text-[11px] text-slate-500">{idx + 1}.</span>
                <span className="h-2 w-2 rounded-sm" style={{ background: CLIMBER_PALETTE[row.name] ?? "#fff" }} />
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
            Example data. Pops up when a setter books, overtakes, or takes 1st.
          </p>
        </div>
      )}
    </div>
  );
}

function computeRanked(counts: Record<string, number>, streaks: Record<string, number>): RankedRow[] {
  return [...SETTERS]
    .map((s) => ({ name: s, count: counts[s] ?? 0, streak: streaks[s] ?? 0 }))
    .sort((a, b) => b.count - a.count);
}

function rankedOrder(counts: Record<string, number>): string[] {
  return [...SETTERS].sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0));
}

/** --- Mountain scene (pixel-art SVG) --- */

interface SceneProps {
  width: number;
  height: number;
  ranked: RankedRow[];
  target: number;
  leader: string | null;
  event: PopupEvent;
}

function MountainScene({ width: W, height: H, ranked, target, leader, event }: SceneProps) {
  // Ranked list drives rope lane order (leader on right-most lane).
  const lanes = [...ranked].reverse(); // leftmost = lowest rank; rightmost = leader
  const laneCount = lanes.length;

  const rockLeft = Math.round(W * 0.1);
  const rockRight = Math.round(W * 0.95);
  const rockWidth = rockRight - rockLeft;
  const anchorY = Math.round(H * 0.1);
  const baseY = Math.round(H - 20);

  const laneX = (laneIdx: number) => rockLeft + ((laneIdx + 0.5) * rockWidth) / laneCount;
  const progressY = (progress: number) => {
    const p = Math.min(1.1, Math.max(0, progress));
    return baseY - (baseY - anchorY) * p;
  };

  const activeSetter = event.setter;
  const activeOther = event.kind === "overtake" ? event.overtaken : event.kind === "first" ? event.previous : null;

  return (
    <div
      className="relative overflow-hidden"
      style={{ width: W, height: H, imageRendering: "pixelated" }}
    >
      <svg
        width={W}
        height={H}
        viewBox={`0 0 ${W} ${H}`}
        shapeRendering="crispEdges"
        preserveAspectRatio="none"
        style={{ position: "absolute", inset: 0 }}
      >
        <defs>
          <linearGradient id="sm-sky" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#ff5f1f" />
            <stop offset="40%" stopColor="#ff8a37" />
            <stop offset="75%" stopColor="#ffb864" />
            <stop offset="100%" stopColor="#ffd98a" />
          </linearGradient>
          <linearGradient id="sm-sun" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#fff2b8" />
            <stop offset="100%" stopColor="#ffd060" />
          </linearGradient>
        </defs>

        {/* Sky */}
        <rect x={0} y={0} width={W} height={H} fill="url(#sm-sky)" />

        {/* Pixel sun — stack of rects for a chunky circle */}
        <SunPixel cx={W * 0.78} cy={H * 0.55} r={Math.max(8, Math.round(H * 0.12))} />

        {/* Far ridge (parallax layer 1) */}
        <polygon
          fill="#5f8cb9"
          opacity={0.75}
          points={`0,${H * 0.65} ${W * 0.1},${H * 0.5} ${W * 0.22},${H * 0.6} ${W * 0.35},${H * 0.45} ${W * 0.48},${H * 0.58} ${W * 0.6},${H * 0.4} ${W * 0.74},${H * 0.55} ${W * 0.88},${H * 0.42} ${W},${H * 0.55} ${W},${H * 0.75} 0,${H * 0.75}`}
        />
        {/* Mid ridge */}
        <polygon
          fill="#3d5e80"
          opacity={0.88}
          points={`0,${H * 0.72} ${W * 0.08},${H * 0.6} ${W * 0.2},${H * 0.68} ${W * 0.32},${H * 0.55} ${W * 0.46},${H * 0.68} ${W * 0.58},${H * 0.52} ${W * 0.72},${H * 0.65} ${W * 0.86},${H * 0.55} ${W},${H * 0.68} ${W},${H * 0.82} 0,${H * 0.82}`}
        />

        {/* Main mountain silhouette */}
        <polygon
          fill="#453136"
          points={`${-W * 0.05},${H} ${W * 0.08},${H * 0.75} ${W * 0.2},${H * 0.55} ${W * 0.36},${H * 0.3} ${W * 0.5},${H * 0.12} ${W * 0.64},${H * 0.3} ${W * 0.8},${H * 0.55} ${W * 0.92},${H * 0.75} ${W * 1.05},${H}`}
        />
        {/* Mountain lit face — orange */}
        <polygon
          fill="#c9743f"
          points={`${W * 0.2},${H * 0.55} ${W * 0.36},${H * 0.3} ${W * 0.5},${H * 0.12} ${W * 0.42},${H * 0.28} ${W * 0.34},${H * 0.45} ${W * 0.26},${H * 0.6}`}
        />
        {/* Mountain lit face edge highlight */}
        <polygon
          fill="#e59457"
          points={`${W * 0.36},${H * 0.3} ${W * 0.5},${H * 0.12} ${W * 0.48},${H * 0.18} ${W * 0.4},${H * 0.3}`}
        />
        {/* Rock texture: scattered ledges and cracks as rects/lines */}
        <RockTexture W={W} H={H} />

        {/* Snow cap */}
        <polygon
          fill="#f8f6f2"
          points={`${W * 0.44},${H * 0.2} ${W * 0.5},${H * 0.12} ${W * 0.56},${H * 0.2} ${W * 0.52},${H * 0.22} ${W * 0.5},${H * 0.17} ${W * 0.48},${H * 0.22}`}
        />
        <polygon
          fill="#dfe9f1"
          points={`${W * 0.48},${H * 0.22} ${W * 0.5},${H * 0.17} ${W * 0.52},${H * 0.22} ${W * 0.515},${H * 0.26} ${W * 0.485},${H * 0.26}`}
        />

        {/* Summit flag + anchor */}
        <rect x={W * 0.498} y={H * 0.06} width={1.5} height={H * 0.08} fill="#2a1f1a" />
        <polygon
          points={`${W * 0.502},${H * 0.065} ${W * 0.56},${H * 0.085} ${W * 0.502},${H * 0.105}`}
          fill="#ff375f"
        />
        <rect x={W * 0.49} y={anchorY - 4} width={W * 0.025} height={4} fill="#1a1115" />
        <rect x={W * 0.495} y={anchorY - 6} width={W * 0.015} height={2} fill="#4a3f3a" />

        {/* Pine tree line at base */}
        <PineLine W={W} H={H} />

        {/* Ropes: one per lane, from summit anchor to lane base. Climbers climb up their own rope. */}
        {lanes.map((row, idx) => {
          const x = laneX(idx);
          const isActive = row.name === activeSetter || row.name === activeOther;
          return (
            <Rope
              key={`rope-${row.name}`}
              x1={W * 0.5}
              y1={anchorY}
              x2={x}
              y2={baseY + 4}
              color={isActive ? "#f6f0e4" : "#3a2c25"}
            />
          );
        })}
      </svg>

      {/* Drifting clouds (CSS-animated) */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="ls-cloud-drift absolute"
          style={{
            top: H * 0.28,
            left: 0,
            width: "100%",
            animation: "ls-cloud-drift 42s linear infinite",
          }}
        >
          <CloudSprite w={48} h={14} />
        </div>
        <div
          className="ls-cloud-drift absolute"
          style={{
            top: H * 0.18,
            left: 0,
            width: "100%",
            animation: "ls-cloud-drift 68s linear infinite",
            animationDelay: "-22s",
            opacity: 0.85,
          }}
        >
          <CloudSprite w={34} h={10} />
        </div>
        <div
          className="ls-cloud-drift absolute"
          style={{
            top: H * 0.42,
            left: 0,
            width: "100%",
            animation: "ls-cloud-drift 54s linear infinite",
            animationDelay: "-10s",
            opacity: 0.7,
          }}
        >
          <CloudSprite w={28} h={8} />
        </div>
      </div>

      {/* Climbers overlay (not in the SVG so each can have its own CSS animation) */}
      {lanes.map((row, idx) => {
        const x = laneX(idx);
        const y = progressY(row.count / target);
        const isActive = row.name === activeSetter;
        const isOther = row.name === activeOther;
        return (
          <ClimberNode
            key={row.name}
            setter={row.name}
            count={row.count}
            x={x}
            y={y}
            isLeader={row.name === leader}
            event={event}
            isActive={isActive}
            isOther={isOther}
            laneIdx={idx}
            laneCount={laneCount}
          />
        );
      })}

      {/* Overtake / first-place KICK burst between the two climbers */}
      {(event.kind === "overtake" || event.kind === "first") && activeOther && (
        <KickBurst
          lanes={lanes}
          activeSetter={activeSetter}
          activeOther={activeOther}
          laneX={laneX}
          progressY={progressY}
          target={target}
        />
      )}

      {/* Booking +1 burst above climber */}
      {event.kind === "booking" && (
        <PlusBurst
          lanes={lanes}
          setter={activeSetter}
          laneX={laneX}
          progressY={progressY}
          count={event.count}
          target={target}
        />
      )}
    </div>
  );
}

/** Pine tree line — chunky pixel silhouettes at the base. */
function PineLine({ W, H }: { W: number; H: number }) {
  const count = Math.max(10, Math.floor(W / 24));
  return (
    <g fill="#0b1618">
      {Array.from({ length: count }, (_, i) => {
        const cx = (i + 0.5) * (W / count);
        const hSize = 10 + ((i * 11) % 7);
        return (
          <g key={i}>
            <polygon points={`${cx - hSize * 0.6},${H - 4} ${cx},${H - hSize * 1.6} ${cx + hSize * 0.6},${H - 4}`} />
            <polygon
              points={`${cx - hSize * 0.75},${H - 2} ${cx},${H - hSize * 1.2} ${cx + hSize * 0.75},${H - 2}`}
              opacity={0.8}
            />
          </g>
        );
      })}
      <rect x={0} y={H - 4} width={W} height={4} />
    </g>
  );
}

/** Rock texture — scattered chunky rect ledges + a couple of diagonal cracks. */
function RockTexture({ W, H }: { W: number; H: number }) {
  const ledges = [
    { x: 0.26, y: 0.52, w: 0.08, h: 0.015, fill: "#8a5436" },
    { x: 0.42, y: 0.38, w: 0.1, h: 0.014, fill: "#8a5436" },
    { x: 0.6, y: 0.5, w: 0.09, h: 0.016, fill: "#8a5436" },
    { x: 0.72, y: 0.65, w: 0.08, h: 0.015, fill: "#8a5436" },
    { x: 0.18, y: 0.7, w: 0.09, h: 0.016, fill: "#8a5436" },
    { x: 0.32, y: 0.62, w: 0.05, h: 0.012, fill: "#5e3929" },
    { x: 0.5, y: 0.45, w: 0.05, h: 0.012, fill: "#5e3929" },
    { x: 0.66, y: 0.58, w: 0.04, h: 0.012, fill: "#5e3929" },
    { x: 0.44, y: 0.6, w: 0.07, h: 0.012, fill: "#8a5436" },
    { x: 0.56, y: 0.68, w: 0.06, h: 0.014, fill: "#5e3929" },
  ];
  const cracks = [
    { x1: 0.26, y1: 0.38, x2: 0.3, y2: 0.56 },
    { x1: 0.48, y1: 0.22, x2: 0.44, y2: 0.42 },
    { x1: 0.68, y1: 0.42, x2: 0.72, y2: 0.62 },
    { x1: 0.56, y1: 0.5, x2: 0.6, y2: 0.72 },
  ];
  const shadingSpots = [
    { x: 0.2, y: 0.78, w: 0.08, h: 0.03, fill: "#241619" },
    { x: 0.7, y: 0.78, w: 0.1, h: 0.03, fill: "#241619" },
    { x: 0.36, y: 0.82, w: 0.1, h: 0.025, fill: "#241619" },
  ];
  return (
    <g shapeRendering="crispEdges">
      {shadingSpots.map((s, i) => (
        <rect key={`sh-${i}`} x={s.x * W} y={s.y * H} width={s.w * W} height={s.h * H} fill={s.fill} opacity={0.6} />
      ))}
      {ledges.map((l, i) => (
        <rect key={`l-${i}`} x={l.x * W} y={l.y * H} width={l.w * W} height={l.h * H} fill={l.fill} />
      ))}
      {cracks.map((c, i) => (
        <line
          key={`c-${i}`}
          x1={c.x1 * W}
          y1={c.y1 * H}
          x2={c.x2 * W}
          y2={c.y2 * H}
          stroke="#1a0e0e"
          strokeWidth={1}
          opacity={0.6}
        />
      ))}
    </g>
  );
}

/** Pixel sun built from stacked rects (chunky circle feel). */
function SunPixel({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const rows: { y: number; w: number }[] = [];
  const step = Math.max(1, Math.round(r / 6));
  for (let dy = -r; dy <= r; dy += step) {
    const halfW = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
    if (halfW > 0) rows.push({ y: cy + dy, w: halfW * 2 });
  }
  return (
    <g>
      {rows.map((row, i) => (
        <rect key={i} x={cx - row.w / 2} y={row.y} width={row.w} height={step} fill="url(#sm-sun)" />
      ))}
      {/* subtle glow */}
      <circle cx={cx} cy={cy} r={r * 1.35} fill="#ffcf6a" opacity={0.18} />
    </g>
  );
}

/** Drifting cloud sprite — chunky stacked pixel rects. */
function CloudSprite({ w, h }: { w: number; h: number }) {
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges">
      <rect x={w * 0.15} y={h * 0.35} width={w * 0.7} height={h * 0.45} fill="#f2f6fa" opacity={0.85} />
      <rect x={w * 0.1} y={h * 0.45} width={w * 0.8} height={h * 0.3} fill="#f2f6fa" opacity={0.85} />
      <rect x={w * 0.25} y={h * 0.2} width={w * 0.35} height={h * 0.2} fill="#f2f6fa" opacity={0.85} />
      <rect x={w * 0.5} y={h * 0.25} width={w * 0.25} height={h * 0.18} fill="#f2f6fa" opacity={0.85} />
    </svg>
  );
}

/** Rope line with subtle sway via SVG stroke-dash + a slight curve. */
function Rope({ x1, y1, x2, y2, color }: { x1: number; y1: number; x2: number; y2: number; color: string }) {
  // Quadratic bezier with subtle midpoint offset for sway.
  const mx = (x1 + x2) / 2 + (x2 - x1) * 0.04;
  const my = (y1 + y2) / 2 + 4;
  return <path d={`M${x1} ${y1} Q${mx} ${my} ${x2} ${y2}`} stroke={color} strokeWidth={1.5} fill="none" opacity={0.8} />;
}

/** Climber overlay node: positions a 2-frame animated pixel sprite + name tag. */
function ClimberNode({
  setter,
  count,
  x,
  y,
  isLeader,
  event,
  isActive,
  isOther,
  laneIdx,
  laneCount,
}: {
  setter: string;
  count: number;
  x: number;
  y: number;
  isLeader: boolean;
  event: PopupEvent;
  isActive: boolean;
  isOther: boolean;
  laneIdx: number;
  laneCount: number;
}) {
  const color = CLIMBER_PALETTE[setter] ?? "#fff";
  const helmet = CLIMBER_HELMET[setter] ?? color;
  // Stagger name tags left/right alternately based on lane index so they never overlap.
  const tagRight = laneIdx > laneCount / 2;
  const kick = event.kind !== "booking" && isActive;
  const swing = event.kind !== "booking" && isOther;
  const bookingBump = event.kind === "booking" && isActive;

  return (
    <div
      className={bookingBump ? "ls-slide-down-small" : ""}
      style={{
        position: "absolute",
        left: x - 10,
        top: y - 24,
        width: 20,
        transition: "left 420ms ease, top 620ms ease",
        animation: bookingBump ? "ls-slide-down-small 500ms ease-out both" : undefined,
      }}
    >
      {/* Name tag */}
      <div
        className="absolute top-[22px] whitespace-nowrap rounded-[3px] bg-black/70 px-1 py-[1px] text-[9px] font-semibold leading-tight shadow"
        style={{
          color,
          left: tagRight ? 20 : undefined,
          right: tagRight ? undefined : 20,
          borderLeft: tagRight ? `2px solid ${color}` : undefined,
          borderRight: tagRight ? undefined : `2px solid ${color}`,
        }}
      >
        {setter.split(" ")[0]} ({count})
      </div>
      {/* Climber sprite */}
      <div
        className={`relative ${swing ? "origin-top" : ""}`}
        style={{
          width: 20,
          height: 28,
          transformOrigin: "top center",
          animation: swing ? "ls-swing 900ms ease-in-out 2" : undefined,
        }}
      >
        {kick ? (
          <ClimberSprite color={color} helmet={helmet} pose="kick" isLeader={isLeader} />
        ) : (
          <>
            <div
              className="absolute inset-0"
              style={{ animation: "ls-climb-a 0.6s steps(1) infinite" }}
            >
              <ClimberSprite color={color} helmet={helmet} pose="a" isLeader={isLeader} />
            </div>
            <div
              className="absolute inset-0"
              style={{ animation: "ls-climb-b 0.6s steps(1) infinite" }}
            >
              <ClimberSprite color={color} helmet={helmet} pose="b" isLeader={isLeader} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Pixel climber sprite with helmet, face, harness, limbs. 3 poses: climb-a, climb-b, kick. */
function ClimberSprite({
  color,
  helmet,
  pose,
  isLeader,
}: {
  color: string;
  helmet: string;
  pose: "a" | "b" | "kick";
  isLeader: boolean;
}) {
  const vb = 20;
  const vbH = 28;
  return (
    <svg width={vb} height={vbH} viewBox={`0 0 ${vb} ${vbH}`} shapeRendering="crispEdges">
      {/* Crown for leader (sits above helmet) */}
      {isLeader && (
        <g fill="#ffd60a">
          <rect x={7} y={0} width={6} height={1} />
          <rect x={7} y={1} width={1} height={1} />
          <rect x={10} y={1} width={1} height={1} />
          <rect x={12} y={1} width={1} height={1} />
        </g>
      )}
      {/* Helmet */}
      <rect x={6} y={2} width={8} height={1} fill={helmet} />
      <rect x={5} y={3} width={10} height={2} fill={helmet} />
      <rect x={5} y={5} width={10} height={1} fill="#1a0e0e" />
      {/* Face */}
      <rect x={6} y={6} width={8} height={2} fill="#efc69b" />
      <rect x={7} y={7} width={1} height={1} fill="#1a0e0e" />
      <rect x={12} y={7} width={1} height={1} fill="#1a0e0e" />
      {/* Body (jacket + harness strap) */}
      <rect x={5} y={8} width={10} height={6} fill={color} />
      <rect x={5} y={11} width={10} height={1} fill="#1a0e0e" opacity={0.55} />
      <rect x={6} y={13} width={8} height={1} fill="#1a0e0e" opacity={0.55} />
      {/* Backpack lump on left */}
      <rect x={4} y={9} width={1} height={4} fill="#2a1f1a" />

      {pose === "a" && (
        <>
          {/* Left arm reaching up (gripping rope) */}
          <rect x={3} y={6} width={1} height={3} fill={color} />
          <rect x={4} y={5} width={1} height={2} fill={color} />
          <rect x={3} y={4} width={2} height={1} fill="#efc69b" />
          {/* Right arm down */}
          <rect x={15} y={10} width={1} height={4} fill={color} />
          <rect x={14} y={14} width={2} height={1} fill="#efc69b" />
          {/* Legs: left bent, right straight */}
          <rect x={6} y={14} width={2} height={3} fill="#2a1f1a" />
          <rect x={8} y={17} width={2} height={1} fill="#2a1f1a" />
          <rect x={11} y={14} width={2} height={5} fill="#2a1f1a" />
          {/* Boots */}
          <rect x={7} y={17} width={3} height={2} fill="#1a1115" />
          <rect x={10} y={18} width={3} height={2} fill="#1a1115" />
        </>
      )}
      {pose === "b" && (
        <>
          {/* Right arm reaching up */}
          <rect x={16} y={6} width={1} height={3} fill={color} />
          <rect x={15} y={5} width={1} height={2} fill={color} />
          <rect x={15} y={4} width={2} height={1} fill="#efc69b" />
          {/* Left arm down */}
          <rect x={4} y={10} width={1} height={4} fill={color} />
          <rect x={3} y={14} width={2} height={1} fill="#efc69b" />
          {/* Legs: right bent, left straight */}
          <rect x={7} y={14} width={2} height={5} fill="#2a1f1a" />
          <rect x={12} y={14} width={2} height={3} fill="#2a1f1a" />
          <rect x={10} y={17} width={2} height={1} fill="#2a1f1a" />
          <rect x={6} y={18} width={3} height={2} fill="#1a1115" />
          <rect x={10} y={17} width={3} height={2} fill="#1a1115" />
        </>
      )}
      {pose === "kick" && (
        <>
          {/* Both arms holding rope above */}
          <rect x={4} y={4} width={2} height={4} fill={color} />
          <rect x={3} y={3} width={3} height={1} fill="#efc69b" />
          {/* Right arm swings — kicker leans into the kick */}
          <rect x={14} y={6} width={2} height={3} fill={color} />
          <rect x={16} y={5} width={2} height={1} fill={color} />
          {/* Supporting leg */}
          <rect x={7} y={14} width={2} height={5} fill="#2a1f1a" />
          <rect x={6} y={19} width={4} height={1} fill="#1a1115" />
          {/* Kicking leg extended to the right */}
          <rect x={12} y={14} width={5} height={2} fill="#2a1f1a" />
          <rect x={17} y={14} width={2} height={1} fill="#1a1115" />
          {/* Motion lines behind the kick */}
          <rect x={18} y={13} width={1} height={1} fill="#fff" />
          <rect x={19} y={15} width={1} height={1} fill="#fff" />
        </>
      )}
    </svg>
  );
}

/** Pixel KICK burst — stars + the word KICK! between the two climbers. */
function KickBurst({
  lanes,
  activeSetter,
  activeOther,
  laneX,
  progressY,
  target,
}: {
  lanes: RankedRow[];
  activeSetter: string;
  activeOther: string;
  laneX: (idx: number) => number;
  progressY: (p: number) => number;
  target: number;
}) {
  const a = lanes.findIndex((l) => l.name === activeSetter);
  const b = lanes.findIndex((l) => l.name === activeOther);
  if (a < 0 || b < 0) return null;
  const ax = laneX(a);
  const bx = laneX(b);
  const ay = progressY((lanes[a]!.count ?? 0) / target);
  const by = progressY((lanes[b]!.count ?? 0) / target);
  const cx = (ax + bx) / 2;
  const cy = (ay + by) / 2 - 10;
  return (
    <div
      className="ls-kick-flash pointer-events-none absolute"
      style={{
        left: cx - 28,
        top: cy - 18,
        width: 56,
        height: 36,
        animation: "ls-kick-flash 900ms ease-out both",
      }}
    >
      <svg width="56" height="36" viewBox="0 0 56 36" shapeRendering="crispEdges">
        {/* Impact starburst */}
        <polygon points="28,2 32,14 44,10 36,20 50,24 34,24 32,34 26,24 10,26 22,20 6,12 24,14" fill="#fff6c8" stroke="#ffb400" strokeWidth={1} />
        {/* KICK! text as pixel letters */}
        <g fill="#8a1e00" transform="translate(13,13)">
          <PixelText text="KICK!" />
        </g>
      </svg>
    </div>
  );
}

/** +1 pop above a climber when they book. */
function PlusBurst({
  lanes,
  setter,
  laneX,
  progressY,
  count,
  target,
}: {
  lanes: RankedRow[];
  setter: string;
  laneX: (idx: number) => number;
  progressY: (p: number) => number;
  count: number;
  target: number;
}) {
  const idx = lanes.findIndex((l) => l.name === setter);
  if (idx < 0) return null;
  const x = laneX(idx);
  const y = progressY(count / target) - 26;
  return (
    <div
      className="pointer-events-none absolute"
      style={{
        left: x - 14,
        top: y,
        animation: "ls-summit-plus 1100ms ease-out forwards",
      }}
    >
      <div
        className="rounded-md px-1.5 py-[2px] text-[10px] font-bold shadow"
        style={{ background: "#30d158", color: "#0a1b0a", border: "1px solid #3bf07b" }}
      >
        +1
      </div>
    </div>
  );
}

/** Pixel letters for "KICK!" — tiny 3x5 glyphs. */
function PixelText({ text }: { text: string }) {
  const glyphs: Record<string, number[][]> = {
    K: [
      [1, 0, 1],
      [1, 1, 0],
      [1, 1, 0],
      [1, 1, 0],
      [1, 0, 1],
    ],
    I: [
      [1, 1, 1],
      [0, 1, 0],
      [0, 1, 0],
      [0, 1, 0],
      [1, 1, 1],
    ],
    C: [
      [0, 1, 1],
      [1, 0, 0],
      [1, 0, 0],
      [1, 0, 0],
      [0, 1, 1],
    ],
    "!": [
      [1],
      [1],
      [1],
      [0],
      [1],
    ],
  };
  let x = 0;
  const parts: { x: number; y: number; w: number; h: number }[] = [];
  for (const ch of text) {
    const g = glyphs[ch];
    if (!g) {
      x += 2;
      continue;
    }
    const w = g[0]!.length;
    for (let r = 0; r < g.length; r++) {
      for (let c = 0; c < w; c++) {
        if (g[r]![c]) parts.push({ x: x + c, y: r, w: 1, h: 1 });
      }
    }
    x += w + 1;
  }
  return (
    <>
      {parts.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={p.w} height={p.h} />
      ))}
    </>
  );
}

/** Bottom toast — short description of the current event. */
function EventToast({ event }: { event: PopupEvent }) {
  const label =
    event.kind === "booking"
      ? `${firstName(event.setter)} just booked a set · ${event.count}`
      : event.kind === "overtake"
        ? `${firstName(event.setter)} overtakes ${firstName(event.overtaken)}!`
        : `${firstName(event.setter)} takes 1st from ${firstName(event.previous ?? "")}!`;
  const color =
    event.kind === "booking"
      ? "#30d158"
      : event.kind === "first"
        ? "#ffd60a"
        : "#ff9f0a";
  return (
    <div
      className="flex items-center gap-2 border-t border-white/10 px-3 py-2 text-[11px] font-semibold text-white"
      style={{ background: `linear-gradient(90deg, ${color}26 0%, transparent 70%)` }}
    >
      <span className="h-2 w-2 rounded-sm" style={{ background: color }} />
      <span className="truncate">{label}</span>
    </div>
  );
}

function firstName(full: string): string {
  return full.split(" ")[0] ?? full;
}

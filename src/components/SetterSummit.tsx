import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Crown, Flame, Trophy, X } from "lucide-react";
import { SETTERS } from "../data/seed";
import { useCrm } from "../state/CrmContext";

/**
 * Setter Summit — an event-triggered pixel-art hiking race popup.
 *
 * Hidden by default. A popup slides in top-right only when an event fires:
 *   - booking: a setter walks +1 step up the trail
 *   - overtake: a setter passes another (knocks them down → BONK + tumble)
 *   - first: a setter takes 1st place (knock + crown transfer)
 *
 * Events are queued and cycled in the same popup (never stacked), each held
 * ~5.5s so the standings stay readable, then the popup auto-dismisses.
 * Click the popup to expand to the full leaderboard.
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
        {leader && (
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
      <TrailScene
        width={W}
        height={sceneH}
        ranked={ranked}
        target={summit.dailyTarget}
        leader={leader}
        event={current}
      />
      <EventToast event={current} />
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

/** --- Zig-zag trail scene --- */

const TRAIL: readonly { x: number; y: number }[] = [
  { x: 0.08, y: 0.92 },
  { x: 0.9, y: 0.78 },
  { x: 0.16, y: 0.62 },
  { x: 0.84, y: 0.46 },
  { x: 0.5, y: 0.14 },
] as const;

interface TrailPoint {
  x: number;
  y: number;
  facing: 1 | -1;
}

function trailAt(progress: number, W: number, H: number): TrailPoint {
  const p = Math.min(1, Math.max(0, progress));
  const segs = TRAIL.length - 1;
  const lens: number[] = [];
  let total = 0;
  for (let i = 0; i < segs; i++) {
    const a = TRAIL[i]!;
    const b = TRAIL[i + 1]!;
    const dx = (b.x - a.x) * W;
    const dy = (b.y - a.y) * H;
    const len = Math.sqrt(dx * dx + dy * dy);
    lens.push(len);
    total += len;
  }
  let remain = p * total;
  for (let i = 0; i < segs; i++) {
    const len = lens[i]!;
    if (remain <= len || i === segs - 1) {
      const t = len === 0 ? 0 : Math.min(1, remain / len);
      const a = TRAIL[i]!;
      const b = TRAIL[i + 1]!;
      return {
        x: (a.x + (b.x - a.x) * t) * W,
        y: (a.y + (b.y - a.y) * t) * H,
        facing: b.x >= a.x ? 1 : -1,
      };
    }
    remain -= len;
  }
  const last = TRAIL[TRAIL.length - 1]!;
  return { x: last.x * W, y: last.y * H, facing: 1 };
}

function TrailScene({
  width: W,
  height: H,
  ranked,
  target,
  leader,
  event,
}: {
  width: number;
  height: number;
  ranked: RankedRow[];
  target: number;
  leader: string | null;
  event: PopupEvent;
}) {
  const activeSetter = event.setter;
  const activeOther = event.kind === "overtake" ? event.overtaken : event.kind === "first" ? event.previous : null;

  const [recoveryStage, setRecoveryStage] = useState<0 | 1>(0);
  useEffect(() => {
    setRecoveryStage(0);
    if (event.kind === "booking") return;
    const t = window.setTimeout(() => setRecoveryStage(1), 2400);
    return () => window.clearTimeout(t);
  }, [event.id, event.kind]);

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
            <stop offset="45%" stopColor="#ff9b48" />
            <stop offset="100%" stopColor="#ffd98a" />
          </linearGradient>
        </defs>
        {/* Sky */}
        <rect x={0} y={0} width={W} height={H} fill="url(#sm-sky)" />

        {/* Pixel sun — chunky filled block */}
        <PixelSun cx={W * 0.82} cy={H * 0.55} r={Math.max(7, Math.round(H * 0.11))} />

        {/* Distant ridges — parallax */}
        <polygon
          fill="#5f8cb9"
          opacity={0.75}
          points={`0,${H * 0.66} ${W * 0.12},${H * 0.52} ${W * 0.26},${H * 0.6} ${W * 0.42},${H * 0.46} ${W * 0.58},${H * 0.56} ${W * 0.74},${H * 0.44} ${W * 0.9},${H * 0.54} ${W},${H * 0.48} ${W},${H * 0.72} 0,${H * 0.72}`}
        />
        <polygon
          fill="#3d5e80"
          opacity={0.92}
          points={`0,${H * 0.74} ${W * 0.1},${H * 0.62} ${W * 0.26},${H * 0.68} ${W * 0.38},${H * 0.58} ${W * 0.54},${H * 0.68} ${W * 0.66},${H * 0.54} ${W * 0.82},${H * 0.66} ${W},${H * 0.6} ${W},${H * 0.82} 0,${H * 0.82}`}
        />

        {/* Main mountain silhouette */}
        <polygon
          fill="#3f2a2f"
          points={`${-W * 0.05},${H} ${W * 0.06},${H * 0.75} ${W * 0.22},${H * 0.55} ${W * 0.38},${H * 0.3} ${W * 0.5},${H * 0.12} ${W * 0.64},${H * 0.3} ${W * 0.82},${H * 0.55} ${W * 0.94},${H * 0.75} ${W * 1.05},${H}`}
        />
        {/* Lit face */}
        <polygon
          fill="#c66d3b"
          points={`${W * 0.22},${H * 0.55} ${W * 0.38},${H * 0.3} ${W * 0.5},${H * 0.12} ${W * 0.4},${H * 0.3} ${W * 0.32},${H * 0.46} ${W * 0.26},${H * 0.6}`}
        />
        {/* Snow cap */}
        <polygon
          fill="#f8f6f2"
          points={`${W * 0.42},${H * 0.22} ${W * 0.5},${H * 0.12} ${W * 0.58},${H * 0.22} ${W * 0.54},${H * 0.22} ${W * 0.5},${H * 0.16} ${W * 0.46},${H * 0.22}`}
        />
        <polygon
          fill="#dfe9f1"
          points={`${W * 0.46},${H * 0.22} ${W * 0.5},${H * 0.16} ${W * 0.54},${H * 0.22} ${W * 0.52},${H * 0.26} ${W * 0.48},${H * 0.26}`}
        />

        {/* Hiking trail: pixel stepping-stones along the zig-zag */}
        <TrailPath W={W} H={H} />

        {/* Summit flag */}
        <g>
          <rect x={W * 0.498} y={H * 0.06} width={1.5} height={H * 0.08} fill="#2a1f1a" />
          <polygon
            points={`${W * 0.502},${H * 0.065} ${W * 0.56},${H * 0.085} ${W * 0.502},${H * 0.105}`}
            fill="#ff375f"
          />
        </g>

        {/* Pine tree line at base */}
        <PineLine W={W} H={H} />
      </svg>

      {/* Drifting clouds */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div className="absolute" style={{ top: H * 0.26, width: "100%", animation: "ls-cloud-drift 46s linear infinite" }}>
          <CloudSprite w={48} h={14} />
        </div>
        <div
          className="absolute"
          style={{
            top: H * 0.16,
            width: "100%",
            animation: "ls-cloud-drift 72s linear infinite",
            animationDelay: "-18s",
            opacity: 0.85,
          }}
        >
          <CloudSprite w={34} h={10} />
        </div>
      </div>

      {/* Walkers (overlay so each has its own animation state) */}
      {ranked.map((row) => {
        const isOvertakenInEvent =
          (event.kind === "overtake" || event.kind === "first") && row.name === activeOther;
        const fallbackOffset = isOvertakenInEvent && recoveryStage === 0 ? -0.1 : 0;
        const rawProgress = row.count / target;
        const effProgress = Math.max(0, rawProgress + fallbackOffset);
        const pos = trailAt(effProgress, W, H);
        const isActive = row.name === activeSetter;
        const sprite: WalkerPose = isOvertakenInEvent && recoveryStage === 0 ? "fallen" : "walk";
        return (
          <WalkerNode
            key={row.name}
            setter={row.name}
            count={row.count}
            x={pos.x}
            y={pos.y}
            facing={pos.facing}
            pose={sprite}
            isLeader={row.name === leader}
            bookingPing={event.kind === "booking" && isActive}
            tagSide={row.name.length % 2 === 0 ? "right" : "left"}
          />
        );
      })}

      {/* Bonk burst between the two climbers during an overtake */}
      {(event.kind === "overtake" || event.kind === "first") && activeOther && (
        <BonkBurst
          W={W}
          H={H}
          ranked={ranked}
          target={target}
          overtaker={activeSetter}
          overtaken={activeOther}
          visible={recoveryStage === 0}
        />
      )}

      {/* +1 pop above the booker's walker */}
      {event.kind === "booking" && (
        <PlusPop
          W={W}
          H={H}
          ranked={ranked}
          target={target}
          setter={activeSetter}
          count={event.count}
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

/** Pixel sun — stacked rects for a chunky circle shape. */
function PixelSun({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  const rows: { y: number; w: number }[] = [];
  const step = Math.max(1, Math.round(r / 6));
  for (let dy = -r; dy <= r; dy += step) {
    const halfW = Math.round(Math.sqrt(Math.max(0, r * r - dy * dy)));
    if (halfW > 0) rows.push({ y: cy + dy, w: halfW * 2 });
  }
  return (
    <g>
      <circle cx={cx} cy={cy} r={r * 1.4} fill="#ffcf6a" opacity={0.18} />
      {rows.map((row, i) => (
        <rect key={i} x={cx - row.w / 2} y={row.y} width={row.w} height={step} fill="#ffe28a" />
      ))}
    </g>
  );
}

/** Chunky cloud sprite. */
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

/** Zig-zag hiking trail — dashed "stepping stone" segments along each TRAIL segment. */
function TrailPath({ W, H }: { W: number; H: number }) {
  const segs = TRAIL.length - 1;
  const parts: ReactElement[] = [];
  let k = 0;
  for (let i = 0; i < segs; i++) {
    const a = TRAIL[i]!;
    const b = TRAIL[i + 1]!;
    const steps = 14;
    for (let j = 0; j < steps; j++) {
      const t = (j + 0.5) / steps;
      const x = (a.x + (b.x - a.x) * t) * W;
      const y = (a.y + (b.y - a.y) * t) * H;
      parts.push(<rect key={`st-${k++}`} x={x - 2} y={y - 1} width={4} height={2} fill="#8f6a55" opacity={0.7} />);
    }
  }
  return <g shapeRendering="crispEdges">{parts}</g>;
}

type WalkerPose = "walk" | "fallen";

/** Walker node — positioned on the trail, with stacked name tag. */
function WalkerNode({
  setter,
  count,
  x,
  y,
  facing,
  pose,
  isLeader,
  bookingPing,
  tagSide,
}: {
  setter: string;
  count: number;
  x: number;
  y: number;
  facing: 1 | -1;
  pose: WalkerPose;
  isLeader: boolean;
  bookingPing: boolean;
  tagSide: "left" | "right";
}) {
  const color = CLIMBER_PALETTE[setter] ?? "#fff";
  const helmet = CLIMBER_HELMET[setter] ?? color;
  return (
    <div
      style={{
        position: "absolute",
        left: x - 10,
        top: y - 22,
        width: 20,
        transition: "left 420ms cubic-bezier(0.22,0.9,0.3,1), top 540ms cubic-bezier(0.22,0.9,0.3,1)",
        animation: bookingPing ? "ls-slide-down-small 500ms ease-out both" : undefined,
      }}
    >
      {/* Name + count tag — side offset per setter so neighbors don't overlap */}
      <div
        className="absolute whitespace-nowrap rounded-[3px] bg-black/75 px-1 py-[1px] text-[9px] font-semibold leading-tight shadow"
        style={{
          color,
          top: pose === "fallen" ? 16 : 2,
          left: tagSide === "right" ? 20 : undefined,
          right: tagSide === "right" ? undefined : 20,
          borderLeft: tagSide === "right" ? `2px solid ${color}` : undefined,
          borderRight: tagSide === "right" ? undefined : `2px solid ${color}`,
        }}
      >
        {setter.split(" ")[0]} ({count})
      </div>
      <div
        style={{
          width: 20,
          height: 24,
          transform: `scaleX(${facing})`,
          transformOrigin: "center",
        }}
      >
        {pose === "fallen" ? (
          <WalkerSprite color={color} helmet={helmet} pose="fallen" isLeader={isLeader} />
        ) : (
          <>
            <div className="absolute inset-0" style={{ animation: "ls-climb-a 0.6s steps(1) infinite" }}>
              <WalkerSprite color={color} helmet={helmet} pose="walk-a" isLeader={isLeader} />
            </div>
            <div className="absolute inset-0" style={{ animation: "ls-climb-b 0.6s steps(1) infinite" }}>
              <WalkerSprite color={color} helmet={helmet} pose="walk-b" isLeader={isLeader} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Pixel walker sprite — helmet, face, pack, legs. Poses: walk-a, walk-b, fallen. */
function WalkerSprite({
  color,
  helmet,
  pose,
  isLeader,
}: {
  color: string;
  helmet: string;
  pose: "walk-a" | "walk-b" | "fallen";
  isLeader: boolean;
}) {
  if (pose === "fallen") {
    return (
      <svg width={20} height={24} viewBox="0 0 20 24" shapeRendering="crispEdges">
        {/* Lying on back horizontally */}
        <rect x={3} y={14} width={12} height={4} fill={color} />
        <rect x={13} y={13} width={4} height={3} fill={helmet} />
        <rect x={13} y={16} width={3} height={1} fill="#efc69b" />
        <rect x={2} y={16} width={4} height={2} fill="#2a1f1a" />
        <rect x={5} y={18} width={2} height={1} fill="#1a1115" />
        <rect x={0} y={16} width={3} height={1} fill="#1a1115" />
        {/* Stars over head */}
        <g>
          <rect x={14} y={8} width={1} height={1} fill="#ffd60a" />
          <rect x={16} y={6} width={1} height={1} fill="#ffd60a" />
          <rect x={17} y={9} width={1} height={1} fill="#ffd60a" />
          <rect x={15} y={10} width={1} height={1} fill="#fff" />
          <rect x={18} y={7} width={1} height={1} fill="#fff" />
        </g>
      </svg>
    );
  }
  const vb = 20;
  const vbH = 24;
  return (
    <svg width={vb} height={vbH} viewBox={`0 0 ${vb} ${vbH}`} shapeRendering="crispEdges">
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
      <rect x={8} y={7} width={1} height={1} fill="#1a0e0e" />
      <rect x={11} y={7} width={1} height={1} fill="#1a0e0e" />
      {/* Body (jacket + pack) */}
      <rect x={5} y={8} width={10} height={6} fill={color} />
      <rect x={5} y={11} width={10} height={1} fill="#1a0e0e" opacity={0.55} />
      <rect x={6} y={13} width={8} height={1} fill="#1a0e0e" opacity={0.55} />
      {/* Backpack lump on back */}
      <rect x={3} y={9} width={2} height={4} fill="#2a1f1a" />
      <rect x={2} y={11} width={1} height={2} fill="#2a1f1a" />

      {pose === "walk-a" && (
        <>
          {/* Arm forward + walking stick */}
          <rect x={14} y={9} width={1} height={3} fill={color} />
          <rect x={15} y={10} width={1} height={1} fill="#efc69b" />
          <rect x={16} y={6} width={1} height={10} fill="#8a5a2a" />
          {/* Legs: left forward, right back */}
          <rect x={6} y={14} width={2} height={4} fill="#2a1f1a" />
          <rect x={10} y={14} width={2} height={3} fill="#2a1f1a" />
          <rect x={11} y={17} width={2} height={1} fill="#2a1f1a" />
          <rect x={5} y={18} width={4} height={1} fill="#1a1115" />
          <rect x={11} y={18} width={3} height={1} fill="#1a1115" />
        </>
      )}
      {pose === "walk-b" && (
        <>
          {/* Arm back, walking stick further forward */}
          <rect x={15} y={9} width={1} height={3} fill={color} />
          <rect x={15} y={12} width={1} height={1} fill="#efc69b" />
          <rect x={17} y={5} width={1} height={11} fill="#8a5a2a" />
          {/* Legs: right forward, left back */}
          <rect x={10} y={14} width={2} height={4} fill="#2a1f1a" />
          <rect x={6} y={14} width={2} height={3} fill="#2a1f1a" />
          <rect x={7} y={17} width={2} height={1} fill="#2a1f1a" />
          <rect x={9} y={18} width={4} height={1} fill="#1a1115" />
          <rect x={5} y={18} width={3} height={1} fill="#1a1115" />
        </>
      )}
    </svg>
  );
}

/** BONK! star burst between overtaker and overtaken. */
function BonkBurst({
  W,
  H,
  ranked,
  target,
  overtaker,
  overtaken,
  visible,
}: {
  W: number;
  H: number;
  ranked: RankedRow[];
  target: number;
  overtaker: string;
  overtaken: string;
  visible: boolean;
}) {
  if (!visible) return null;
  const a = ranked.find((r) => r.name === overtaker);
  const b = ranked.find((r) => r.name === overtaken);
  if (!a || !b) return null;
  const pa = trailAt((a.count ?? 0) / target, W, H);
  const pb = trailAt(Math.max(0, (b.count ?? 0) / target - 0.1), W, H);
  const cx = (pa.x + pb.x) / 2;
  const cy = (pa.y + pb.y) / 2 - 14;
  return (
    <div
      className="pointer-events-none absolute"
      style={{
        left: cx - 28,
        top: cy - 18,
        width: 56,
        height: 36,
        animation: "ls-kick-flash 900ms ease-out both",
      }}
    >
      <svg width="56" height="36" viewBox="0 0 56 36" shapeRendering="crispEdges">
        <polygon
          points="28,2 32,14 44,10 36,20 50,24 34,24 32,34 26,24 10,26 22,20 6,12 24,14"
          fill="#fff6c8"
          stroke="#ffb400"
          strokeWidth={1}
        />
        <g fill="#8a1e00" transform="translate(13,13)">
          <PixelText text="BONK!" />
        </g>
      </svg>
    </div>
  );
}

/** +1 pop above the booker's walker. */
function PlusPop({
  W,
  H,
  ranked,
  target,
  setter,
  count,
}: {
  W: number;
  H: number;
  ranked: RankedRow[];
  target: number;
  setter: string;
  count: number;
}) {
  const row = ranked.find((r) => r.name === setter);
  if (!row) return null;
  const pos = trailAt((row.count ?? count) / target, W, H);
  return (
    <div
      className="pointer-events-none absolute"
      style={{
        left: pos.x - 14,
        top: pos.y - 36,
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

/** Pixel letters for short burst text ("BONK!" etc). 3x5 glyphs. */
function PixelText({ text }: { text: string }) {
  const glyphs: Record<string, number[][]> = {
    B: [
      [1, 1, 0],
      [1, 0, 1],
      [1, 1, 0],
      [1, 0, 1],
      [1, 1, 0],
    ],
    O: [
      [0, 1, 0],
      [1, 0, 1],
      [1, 0, 1],
      [1, 0, 1],
      [0, 1, 0],
    ],
    N: [
      [1, 0, 1],
      [1, 1, 1],
      [1, 1, 1],
      [1, 0, 1],
      [1, 0, 1],
    ],
    K: [
      [1, 0, 1],
      [1, 1, 0],
      [1, 1, 0],
      [1, 1, 0],
      [1, 0, 1],
    ],
    "!": [[1], [1], [1], [0], [1]],
  };
  let x = 0;
  const parts: { x: number; y: number }[] = [];
  for (const ch of text) {
    const g = glyphs[ch];
    if (!g) {
      x += 2;
      continue;
    }
    const w = g[0]!.length;
    for (let r = 0; r < g.length; r++) {
      for (let c = 0; c < w; c++) {
        if (g[r]![c]) parts.push({ x: x + c, y: r });
      }
    }
    x += w + 1;
  }
  return (
    <>
      {parts.map((p, i) => (
        <rect key={i} x={p.x} y={p.y} width={1} height={1} />
      ))}
    </>
  );
}

/** Bottom toast — one-line event description. */
function EventToast({ event }: { event: PopupEvent }) {
  const label =
    event.kind === "booking"
      ? `${firstName(event.setter)} just booked a set · ${event.count}`
      : event.kind === "overtake"
        ? `${firstName(event.setter)} knocks down ${firstName(event.overtaken)}!`
        : `${firstName(event.setter)} takes 1st from ${firstName(event.previous ?? "")}!`;
  const color =
    event.kind === "booking" ? "#30d158" : event.kind === "first" ? "#ffd60a" : "#ff9f0a";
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

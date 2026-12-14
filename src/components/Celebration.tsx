import { useEffect, useMemo } from "react";
import { Phone, Trophy } from "lucide-react";
import { useCrm } from "../state/CrmContext";

/** How long the celebration stays on screen before auto-dismissing. */
const SHOW_MS = 4600;

const CONFETTI_COLORS = ["#ff2d55", "#ff9500", "#ffd60a", "#34c759", "#5ac8fa", "#0a84ff", "#af52de"];

export function Celebration() {
  const { state, clearCelebration } = useCrm();
  const celebration = state.celebration;

  useEffect(() => {
    if (!celebration) return;
    const timer = window.setTimeout(() => clearCelebration(), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [celebration, clearCelebration]);

  const confetti = useMemo(() => {
    if (!celebration) return [];
    return Array.from({ length: 70 }, (_, i) => {
      const left = Math.round(Math.random() * 100);
      const delay = Math.round(Math.random() * 1200);
      const duration = 2200 + Math.round(Math.random() * 1600);
      const rotate = Math.round(Math.random() * 360);
      const color = CONFETTI_COLORS[i % CONFETTI_COLORS.length]!;
      const size = 6 + Math.round(Math.random() * 6);
      return { left, delay, duration, rotate, color, size, i };
    });
  }, [celebration?.id]);

  if (!celebration) return null;

  const headline = celebration.mine
    ? `You just hit ${celebration.dialCount} dials`
    : `${celebration.name} just hit ${celebration.dialCount} dials`;

  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden">
      {confetti.map((piece) => (
        <span
          key={piece.i}
          className="absolute top-[-5%] block rounded-sm"
          style={{
            left: `${piece.left}%`,
            width: piece.size,
            height: piece.size * 1.6,
            background: piece.color,
            transform: `rotate(${piece.rotate}deg)`,
            animation: `ls-confetti-fall ${piece.duration}ms ${piece.delay}ms cubic-bezier(0.25,0.8,0.5,1) forwards`,
            opacity: 0.95,
          }}
        />
      ))}

      <div
        className="pointer-events-auto absolute left-1/2 top-[36%] w-[min(92vw,520px)] -translate-x-1/2 -translate-y-1/2 rounded-3xl p-6 text-center text-white"
        style={{
          background:
            "radial-gradient(900px 260px at 20% 0%, rgba(255, 45, 85, 0.35) 0%, transparent 60%), radial-gradient(900px 260px at 80% 100%, rgba(52, 199, 89, 0.3) 0%, transparent 60%), rgba(28,28,30,0.78)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.15), 0 40px 80px -20px rgba(0,0,0,0.65)",
          backdropFilter: "blur(26px) saturate(180%)",
          WebkitBackdropFilter: "blur(26px) saturate(180%)",
          animation: "ls-celebrate-pop 480ms cubic-bezier(0.2,1.2,0.4,1)",
        }}
      >
        <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-3xl"
          style={{
            background: "linear-gradient(135deg, #ffd60a 0%, #ff9500 50%, #ff2d55 100%)",
            boxShadow: "inset 0 1px 0 rgba(255,255,255,0.3), 0 20px 36px -8px rgba(255,120,30,0.6)",
          }}
        >
          <Trophy size={32} className="text-white drop-shadow" />
        </div>
        <h2 className="mt-4 text-[26px] font-semibold tracking-tight">{headline}</h2>
        <p className="mt-1 flex items-center justify-center gap-1 text-[13px] text-slate-300">
          <Phone size={12} />
          Milestone broadcast sent to the whole team.
        </p>
        <button
          type="button"
          onClick={clearCelebration}
          className="pill-button mt-5 rounded-full px-4 py-2 text-[13px] font-semibold text-white"
        >
          Nice
        </button>
      </div>
    </div>
  );
}

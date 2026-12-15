import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Hammer, Phone, Target, Zap } from "lucide-react";
import { useCrm, COOLDOWN_SECONDS } from "../state/CrmContext";
import { CURRENT_USER, SETTERS } from "../data/seed";
import { Avatar } from "./ui";

const GRID = 12;
const POP_MIN_MS = 2000;
const POP_MAX_MS = 5000;
const MOLE_LIFE_MS = 4000;

interface Mole {
  cell: number;
  leadId: string;
  bornAt: number;
  hit?: boolean;
}

/**
 * Whack-a-mole dialer. A mole appears on a dirt tile for a few seconds whenever an
 * unclaimed lead is in the queue; clicking it claims the lead, pushes it to Close
 * (a mock activity), and logs a dial (which respects the per-lead cooldown that
 * blocks power dialing).
 */
export function Dialer() {
  const { state, claimLead, logDial, sendWhisperflow, cooldownRemaining, touchDial } = useCrm();
  const navigate = useNavigate();
  const [mole, setMole] = useState<Mole | null>(null);
  const [hammerAt, setHammerAt] = useState<{ cell: number; at: number } | null>(null);
  const [blocked, setBlocked] = useState<{ leadId: string; name: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const timerRef = useRef<number | null>(null);

  const me = state.session.signedInAs ?? CURRENT_USER;
  const mySets = state.summit.counts[me] ?? 0;

  const queue = useMemo(() => {
    const already = new Set(state.notifications.map((n) => n.leadId));
    return state.leads
      .filter((lead) => already.has(lead.id))
      .sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
  }, [state.leads, state.notifications]);

  const scheduleNext = useCallback(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    const delay = POP_MIN_MS + Math.random() * (POP_MAX_MS - POP_MIN_MS);
    timerRef.current = window.setTimeout(() => {
      const current = queue;
      if (current.length === 0) {
        scheduleNext();
        return;
      }
      const lead = current[Math.floor(Math.random() * current.length)]!;
      const cell = Math.floor(Math.random() * GRID);
      setMole({ cell, leadId: lead.id, bornAt: Date.now() });
    }, delay);
  }, [queue]);

  useEffect(() => {
    scheduleNext();
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [scheduleNext]);

  // Expire the current mole if nobody hits it in time.
  useEffect(() => {
    if (!mole) return;
    const timeout = window.setTimeout(() => {
      setMole(null);
      scheduleNext();
    }, MOLE_LIFE_MS);
    return () => window.clearTimeout(timeout);
  }, [mole, scheduleNext]);

  // Tick for the cooldown badge and point ticker.
  useEffect(() => {
    const interval = window.setInterval(() => setNow(Date.now()), 500);
    return () => window.clearInterval(interval);
  }, []);

  function hit(cell: number) {
    if (!mole || mole.cell !== cell || mole.hit) return;
    setMole({ ...mole, hit: true });
    setHammerAt({ cell, at: Date.now() });
    const lead = claimLead(mole.leadId, true);
    window.setTimeout(() => {
      setHammerAt(null);
      setMole(null);
      scheduleNext();
    }, 450);
    if (!lead) return;
    const result = logDial({ leadId: lead.id, outcome: "attempted", durationSec: 0, mode: "triage", fromMole: true });
    touchDial();
    if (!result.ok) {
      setBlocked({ leadId: lead.id, name: lead.name });
      return;
    }
    // Simulate the Close CRM push happening in the background.
  }

  function openWhisperflow() {
    if (!blocked) return;
    sendWhisperflow(blocked.leadId);
    setBlocked(null);
  }

  const leaderboard = useMemo(() => {
    const rows = [me, ...SETTERS.filter((s) => s !== me)];
    return rows
      .map((setter) => ({ setter, sets: state.summit.counts[setter] ?? 0 }))
      .sort((a, b) => b.sets - a.sets);
  }, [me, state.summit.counts]);

  const activeCooldown = blocked ? cooldownRemaining(blocked.leadId) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col gap-4 overflow-auto p-6">
      <header className="flex flex-wrap items-center gap-3">
        <h1 className="text-[22px] font-semibold tracking-tight">Whakamole</h1>
        <span className="pill-button flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] text-white">
          <Target size={13} className="text-emerald-400" /> {mySets} sets today
        </span>
        <span className="pill-button flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] text-white">
          <Zap size={13} className="text-sky-400" /> {queue.length} in the claim queue
        </span>
        <span className="ml-auto text-[12px] text-slate-400">
          Click the mole to claim the lead, push it to Close and dial. Rules in item 6 still apply.
        </span>
      </header>

      <div className="grid gap-4 md:grid-cols-[1fr_280px]">
        <section
          className="glass-pane relative rounded-3xl p-5"
          style={{
            backgroundImage:
              "radial-gradient(circle at 30% 20%, rgba(141, 100, 65, 0.25), transparent 60%), radial-gradient(circle at 80% 80%, rgba(90, 60, 30, 0.22), transparent 55%)",
          }}
        >
          <div
            role="grid"
            aria-label="Dirt field"
            className="grid gap-3"
            style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}
          >
            {Array.from({ length: GRID }, (_, cell) => {
              const hasMole = mole?.cell === cell;
              const hasHammer = hammerAt?.cell === cell;
              return (
                <button
                  key={cell}
                  type="button"
                  onClick={() => hit(cell)}
                  className="relative aspect-square overflow-hidden rounded-3xl border border-[rgba(255,255,255,0.08)] text-white"
                  style={{
                    background:
                      "radial-gradient(circle at 40% 35%, #3f2a16 0%, #2a1d10 55%, #160d06 100%)",
                    boxShadow:
                      "inset 0 2px 0 rgba(255,255,255,0.08), inset 0 -10px 24px rgba(0,0,0,0.5)",
                  }}
                >
                  {/* Hole */}
                  <span
                    className="absolute inset-x-6 bottom-5 h-6 rounded-full"
                    style={{ background: "radial-gradient(ellipse at center, #0b0603 0%, #19100a 60%, transparent 100%)" }}
                    aria-hidden
                  />
                  {hasMole && (
                    <span
                      data-mole
                      className={`absolute inset-x-[25%] bottom-[18%] top-[18%] origin-bottom rounded-[46%] text-center text-[42px] leading-none transition-transform ${
                        mole?.hit ? "scale-50" : "scale-100"
                      }`}
                      style={{ background: "linear-gradient(180deg, #7a5433 0%, #4a3220 100%)" }}
                    >
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[36px]">🐹</span>
                    </span>
                  )}
                  {hasHammer && (
                    <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-[48px]">
                      <Hammer className="rotate-[-25deg] text-amber-300" size={42} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <p className="mt-3 text-[11px] text-slate-400">
            Mock: a real build posts the claim to Close CRM and triggers the dialer. This prototype logs the dial locally.
          </p>
        </section>

        <aside className="glass-pane flex flex-col rounded-3xl p-4">
          <h2 className="text-[13px] font-semibold uppercase tracking-wide text-slate-400">Leaderboard · Today</h2>
          <p className="mt-1 text-[11px] text-slate-500">Ranked by sets booked today.</p>
          <ul className="mt-3 flex flex-col gap-2">
            {leaderboard.map((row, i) => (
              <li
                key={row.setter}
                className={`flex items-center gap-2 rounded-xl px-2 py-1.5 ${row.setter === me ? "bg-white/[0.08]" : ""}`}
              >
                <span className="w-4 text-[12px] text-slate-500">{i + 1}</span>
                <Avatar name={row.setter} size={22} />
                <span className="flex-1 truncate text-[13px]">{row.setter}</span>
                <span className="text-[13px] font-semibold text-emerald-300 tabular-nums">
                  {row.sets}
                  <span className="ml-1 text-[10px] font-normal text-slate-500">sets</span>
                </span>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      {queue.length === 0 && (
        <p className="glass-pane rounded-2xl p-4 text-[12px] text-slate-400">
          Queue is empty. New leads drop in as top-right notifications; hit them here to score.
        </p>
      )}

      {blocked && (
        <section className="glass-pane fixed bottom-16 left-1/2 z-40 w-[420px] -translate-x-1/2 rounded-3xl p-4 text-[13px] text-white">
          <h3 className="flex items-center gap-2 text-[14px] font-semibold">
            <Phone size={14} className="text-sky-300" /> Cooldown on {blocked.name}
          </h3>
          <p className="mt-1 text-slate-400">
            One dial per lead until the cooldown ends ({activeCooldown}s left of {COOLDOWN_SECONDS}s). Send the Whisperflow
            text instead.
          </p>
          <div className="mt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={openWhisperflow}
              className="rounded-full bg-[#0a84ff] px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-[#409cff]"
            >
              Send Whisperflow text
            </button>
            <button
              type="button"
              onClick={() => navigate(`/leads/${blocked.leadId}?list=leads`)}
              className="pill-button rounded-full px-3 py-1.5 text-[12px] text-white"
            >
              Open lead
            </button>
            <button
              type="button"
              onClick={() => setBlocked(null)}
              className="ml-auto rounded-full px-3 py-1.5 text-[12px] text-slate-400 hover:text-white"
            >
              Close
            </button>
          </div>
        </section>
      )}

      <div className="pointer-events-none fixed left-1/2 top-24 -translate-x-1/2 text-[11px] text-slate-500">
        {now > 0 ? "" : ""}
      </div>
    </div>
  );
}

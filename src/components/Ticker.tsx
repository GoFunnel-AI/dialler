import { useEffect, useMemo, useRef, useState } from "react";
import { useCrm } from "../state/CrmContext";
import { firstName } from "../lib/format";

interface TickerLine {
  id: string;
  text: string;
}

/**
 * Bottom activity ticker — a scrolling stream of recent setter events,
 * like "David just made an outbound set".
 */
export function Ticker() {
  const { state } = useCrm();
  const [offset, setOffset] = useState(0);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef<number>(0);

  const lines = useMemo<TickerLine[]>(() => {
    const recent = state.activities
      .filter((activity) => activity.user)
      .slice(0, 40)
      .map<TickerLine>((activity) => {
        const lead = state.leads.find((l) => l.id === activity.leadId);
        const who = firstName(activity.user);
        const leadName = lead?.name ?? "a lead";
        if (activity.kind === "call") {
          const mode = activity.mode === "triage" ? "triage" : "outbound";
          if (activity.outcome === "answered") return { id: activity.id, text: `${who} just connected with ${leadName} on a ${mode} call` };
          if (activity.outcome === "voicemail") return { id: activity.id, text: `${who} left a voicemail for ${leadName}` };
          return { id: activity.id, text: `${who} dialed ${leadName} (${mode})` };
        }
        if (activity.kind === "meeting") return { id: activity.id, text: `${who} just ran a demo with ${leadName}` };
        if (activity.kind === "email") return { id: activity.id, text: `${who} sent an email to ${leadName}` };
        if (activity.kind === "sms") return { id: activity.id, text: `${who} texted ${leadName}` };
        if (activity.kind === "note") return { id: activity.id, text: `${who} left a note on ${leadName}` };
        if (activity.kind === "task") return { id: activity.id, text: `${who} completed ${activity.title ?? "a task"} on ${leadName}` };
        return { id: activity.id, text: `${who} · ${leadName}` };
      });
    // Add a couple of celebratory lines from points so there's always something to look at.
    const points = Object.entries(state.session.points)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map<TickerLine>(([setter, p], i) => ({ id: `lead_${i}`, text: `🏆 ${firstName(setter)} is at ${p} pts today` }));
    return [...points, ...recent];
  }, [state.activities, state.leads, state.session.points]);

  useEffect(() => {
    if (lines.length === 0) return;
    const step = (ts: number) => {
      if (!lastRef.current) lastRef.current = ts;
      const dt = ts - lastRef.current;
      lastRef.current = ts;
      setOffset((prev) => prev + dt * 0.06);
      rafRef.current = window.requestAnimationFrame(step);
    };
    rafRef.current = window.requestAnimationFrame(step);
    return () => {
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      lastRef.current = 0;
    };
  }, [lines.length]);

  if (lines.length === 0) return null;
  const joined = lines.map((line) => line.text).join("    ·    ");

  return (
    <div className="glass-pane relative h-9 shrink-0 overflow-hidden rounded-2xl text-[12px] text-slate-300">
      <div
        className="absolute whitespace-nowrap py-2"
        style={{ transform: `translateX(-${offset % 2000}px)` }}
      >
        <span className="pl-4">{joined}    ·    {joined}    ·    {joined}</span>
      </div>
    </div>
  );
}

/**
 * Power Dialer route — Parallel Multi-Line Power Dialer (Dec 2026 rebuild).
 *
 * Opens straight onto the parallel dialing view every time: a scrollable
 * Queue panel on the left + 3 or 4 live animated dialing lines in the
 * centre. Each line starts staggered so the progress bars are visibly
 * moving the instant the tab opens, cycles to the next queue lead after
 * ~38 s with no answer, and routes straight into the lead's page with
 * Pickup marked when the setter clicks any active line.
 *
 * The old picker view is gone — the sidebar's Power Dialer link always
 * lands here, even if a single-line DialerBar session is running on a
 * lead page in another tab.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  AudioLines,
  Pause,
  Phone,
  PhoneCall,
  PhoneIncoming,
  Play,
  Search,
  Zap,
} from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { leadsInView, SMART_VIEWS } from "../lib/views";
import type { Lead } from "../types";
import { resolveCallerIdForLead, useCallerIdSettings } from "../lib/callerIdPools";
import { markPickupLocal, startSession } from "../lib/powerDialerStore";

/* ====================================================================== */
/*  PAGE ENTRY                                                            */
/* ====================================================================== */

export function PowerDialerPage() {
  useEffect(() => {
    document.title = "Power Dialer · License & Scale";
  }, []);
  return <ParallelPowerDialer />;
}

/* ====================================================================== */
/*  QUEUE BUILDER                                                         */
/* ====================================================================== */

interface QueueItem {
  lead: Lead;
  phoneDisplay: string;
  listLabel: string;
  listTone: PillTone;
  sourceLabel: string;
  sourceTone: PillTone;
}

type PillTone = "emerald" | "rose" | "sky" | "amber" | "violet" | "fuchsia" | "slate" | "indigo" | "orange";

const PILL_CLASS: Record<PillTone, string> = {
  emerald: "border-emerald-400/40 bg-emerald-500/10 text-emerald-200",
  rose: "border-rose-400/40 bg-rose-500/10 text-rose-200",
  sky: "border-sky-400/40 bg-sky-500/10 text-sky-200",
  amber: "border-amber-400/40 bg-amber-500/10 text-amber-200",
  violet: "border-violet-400/40 bg-violet-500/10 text-violet-200",
  fuchsia: "border-fuchsia-400/40 bg-fuchsia-500/10 text-fuchsia-200",
  slate: "border-slate-400/30 bg-slate-500/10 text-slate-200",
  indigo: "border-indigo-400/40 bg-indigo-500/10 text-indigo-200",
  orange: "border-orange-400/40 bg-orange-500/10 text-orange-200",
};

/** Smart lists the parallel dialer pulls from, in priority order. First
 *  match wins, so a lead tagged Urgent + Speed shows the Urgent pill. */
const BUCKET_PRIORITY: { viewId: string; label: string; tone: PillTone }[] = [
  { viewId: "urgent-dials-3m", label: "Urgent Dials 3m", tone: "rose" },
  { viewId: "speed-to-lead-all", label: "Speed To Lead", tone: "emerald" },
  { viewId: "direct-bookings-no-triage", label: "Direct Booking", tone: "sky" },
  { viewId: "resource-opt-ins", label: "Resource Opt-In", tone: "indigo" },
  { viewId: "webinar-direct-bookings", label: "Webinar · Direct Booking", tone: "violet" },
  { viewId: "webinar-show-nb", label: "Webinar · Show/NB", tone: "violet" },
  { viewId: "webinar-opt-in-ns", label: "Webinar · Opt-In/NS", tone: "violet" },
  { viewId: "nurture-callback-whatsapp", label: "Nurture / Callback", tone: "amber" },
  { viewId: "organic-7-days", label: "Organic (<7 Days)", tone: "slate" },
  { viewId: "paid-7-days", label: "Paid (<7 Days)", tone: "fuchsia" },
];

/** Prettified traffic-origin tag shown beside the smart-list bucket. */
function sourceDisplay(lead: Lead): { label: string; tone: PillTone } {
  const detail = (lead.sourceDetail ?? "").toLowerCase();
  const source = lead.source.toLowerCase();
  if (detail.includes("meta") || detail.includes("facebook") || source.includes("facebook")) {
    return { label: lead.isWebinar ? "FB Ad · Webinar" : "FB Ad VSL", tone: "sky" };
  }
  if (detail.includes("instagram") || source.includes("instagram")) {
    return { label: "IG Organic", tone: "fuchsia" };
  }
  if (detail.includes("youtube") || source.includes("youtube")) {
    return { label: "YouTube", tone: "rose" };
  }
  if (detail.includes("organic search") || detail.includes("google") || source.includes("google")) {
    return { label: "Google Organic", tone: "slate" };
  }
  if (detail.includes("partner") || detail.includes("referral") || source.includes("referral")) {
    return { label: "Partner Referral", tone: "violet" };
  }
  if (detail.includes("webinar")) {
    return { label: "Webinar Opt-In", tone: "indigo" };
  }
  return { label: lead.sourceDetail || "Organic", tone: "slate" };
}

/** Format a stored E.164 / spaced number into a scannable queue display. */
function formatPhoneForQueue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  // US-ish 10-digit → (XXX) XXX-XXXX
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+44") || trimmed.startsWith("0044")) return trimmed;
  if (trimmed.startsWith("+")) return trimmed;
  if (digits.length === 10) return `(${digits.slice(0, 3)}) ${digits.slice(3, 6)}-${digits.slice(6)}`;
  if (digits.length === 11 && digits.startsWith("1")) {
    return `(${digits.slice(1, 4)}) ${digits.slice(4, 7)}-${digits.slice(7)}`;
  }
  return trimmed;
}

function useQueue(): QueueItem[] {
  const { state } = useCrm();
  return useMemo(() => {
    const now = new Date();
    const items: QueueItem[] = [];
    const seen = new Set<string>();

    // Walk priority buckets in order, tagging each lead with the first
    // bucket it matches. A dialable lead needs a phone.
    for (const bucket of BUCKET_PRIORITY) {
      const view = SMART_VIEWS.find((v) => v.id === bucket.viewId);
      if (!view) continue;
      for (const lead of leadsInView(view, state, now)) {
        if (seen.has(lead.id)) continue;
        const contact = state.contacts.find((c) => c.leadId === lead.id);
        if (!contact?.phone) continue;
        seen.add(lead.id);
        const src = sourceDisplay(lead);
        items.push({
          lead,
          phoneDisplay: formatPhoneForQueue(contact.phone),
          listLabel: bucket.label,
          listTone: bucket.tone,
          sourceLabel: src.label,
          sourceTone: src.tone,
        });
      }
    }

    // Top up with any remaining dialable leads so the queue stays full
    // (25+ entries) even if the priority buckets are small in sample data.
    for (const lead of state.leads) {
      if (seen.has(lead.id)) continue;
      if (lead.dnc) continue;
      const contact = state.contacts.find((c) => c.leadId === lead.id);
      if (!contact?.phone) continue;
      seen.add(lead.id);
      const src = sourceDisplay(lead);
      items.push({
        lead,
        phoneDisplay: formatPhoneForQueue(contact.phone),
        listLabel: "Nurture / Callback",
        listTone: "amber",
        sourceLabel: src.label,
        sourceTone: src.tone,
      });
    }
    return items;
  }, [state]);
}

/* ====================================================================== */
/*  PARALLEL DIALER                                                       */
/* ====================================================================== */

interface ActiveLine {
  key: string;
  queueIndex: number;
  startAtMs: number;
  phase: "dialing" | "cycling";
  cycleAtMs?: number;
}

const LINE_DURATION_SEC = 38;
const CYCLE_FLASH_MS = 900;
const INITIAL_OFFSETS = [34, 16, 12, 5];

function ParallelPowerDialer() {
  const queue = useQueue();
  const callerIdSettings = useCallerIdSettings();
  const navigate = useNavigate();

  const [lineCount, setLineCount] = useState<3 | 4>(3);
  const [paused, setPaused] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  const [sessionStartMs] = useState(() => Date.now() - 38_000);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [lines, setLines] = useState<ActiveLine[]>(() => {
    const now = Date.now();
    return Array.from({ length: 3 }).map((_, i) => ({
      key: `line-${i}`,
      queueIndex: i,
      startAtMs: now - (INITIAL_OFFSETS[i] ?? 5) * 1000,
      phase: "dialing" as const,
    }));
  });
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const nextCursorRef = useRef(4);

  // Growing-line animation: tick 10 Hz (plenty smooth for 38 s sweep +
  // keeps React re-renders cheap). Also drives cycling.
  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 100);
    return () => clearInterval(id);
  }, []);

  // Keep lines array in sync with the selected line count.
  useEffect(() => {
    setLines((prev) => {
      if (prev.length === lineCount) return prev;
      if (prev.length < lineCount) {
        const now = Date.now();
        const needed = lineCount - prev.length;
        const extras: ActiveLine[] = [];
        for (let i = 0; i < needed; i++) {
          const queueIndex = nextCursorRef.current;
          nextCursorRef.current = queueIndex + 1;
          extras.push({
            key: `line-${now}-${i}`,
            queueIndex,
            startAtMs: now - (INITIAL_OFFSETS[prev.length + i] ?? 4) * 1000,
            phase: "dialing",
          });
        }
        return [...prev, ...extras];
      }
      // Shrinking — drop lines from the bottom.
      return prev.slice(0, lineCount);
    });
  }, [lineCount]);

  // Cycle lines that reach LINE_DURATION_SEC with no answer.
  useEffect(() => {
    if (paused) return;
    setLines((prev) => {
      let changed = false;
      const activeIndices = new Set(prev.map((l) => l.queueIndex));
      const next = prev.map((line) => {
        if (line.phase === "cycling") {
          if (line.cycleAtMs && nowMs - line.cycleAtMs >= CYCLE_FLASH_MS) {
            // Pull the next queue lead that isn't already active.
            let qi = nextCursorRef.current;
            while (queue.length > 0 && activeIndices.has(qi % queue.length)) {
              qi += 1;
            }
            nextCursorRef.current = qi + 1;
            const newIndex = queue.length > 0 ? qi % queue.length : line.queueIndex;
            activeIndices.delete(line.queueIndex);
            activeIndices.add(newIndex);
            changed = true;
            return {
              ...line,
              queueIndex: newIndex,
              startAtMs: Date.now(),
              phase: "dialing" as const,
              cycleAtMs: undefined,
              key: `line-${Date.now()}-${newIndex}`,
            };
          }
          return line;
        }
        const elapsed = (nowMs - line.startAtMs) / 1000;
        if (elapsed >= LINE_DURATION_SEC) {
          changed = true;
          return { ...line, phase: "cycling" as const, cycleAtMs: Date.now() };
        }
        return line;
      });
      return changed ? next : prev;
    });
  }, [nowMs, paused, queue.length]);

  // Pause resets the start timestamps so the bars don't jump forward on
  // resume — we freeze elapsed and restore it on the next tick.
  const pausedAtMsRef = useRef<number | null>(null);
  useEffect(() => {
    if (paused) {
      pausedAtMsRef.current = Date.now();
      return;
    }
    if (pausedAtMsRef.current !== null) {
      const drift = Date.now() - pausedAtMsRef.current;
      setLines((prev) => prev.map((l) => ({ ...l, startAtMs: l.startAtMs + drift })));
      pausedAtMsRef.current = null;
    }
  }, [paused]);

  const sessionElapsedSec = Math.floor((nowMs - sessionStartMs) / 1000);

  const filteredQueue = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return queue;
    return queue.filter((item) => {
      const blob = `${item.lead.name} ${item.phoneDisplay} ${item.listLabel} ${item.sourceLabel}`.toLowerCase();
      return blob.includes(q);
    });
  }, [queue, searchQuery]);

  const activeQueueIndices = useMemo(() => new Set(lines.map((l) => l.queueIndex)), [lines]);

  const handlePickup = useCallback(
    (line: ActiveLine) => {
      const item = queue[line.queueIndex];
      if (!item) return;
      const leadId = item.lead.id;
      const sessionId = startSession({
        listTitle: "Parallel Power Dialer",
        listKey: "view:parallel-dialer",
        leadIds: [leadId],
        startIndex: 0,
      });
      if (!sessionId) return;
      markPickupLocal();
      navigate(`/leads/${leadId}?list=view:parallel-dialer&session=${sessionId}`);
    },
    [navigate, queue],
  );
  const handlePickupRef = useRef(handlePickup);
  handlePickupRef.current = handlePickup;

  // Auto-pickup: 10–12 s after the stage first starts (or after resume),
  // one of the ringing lines "answers" and we jump straight to that lead's
  // page. Pausing cancels the countdown so the setter can stay on the
  // Power Dialer screen uninterrupted; resuming starts a fresh beat.
  const autoPickupFiredRef = useRef(false);
  useEffect(() => {
    if (autoPickupFiredRef.current) return;
    if (paused) return;
    const delay = 10_000 + Math.random() * 2_000;
    const timer = window.setTimeout(() => {
      if (autoPickupFiredRef.current) return;
      const currentLines = linesRef.current;
      if (currentLines.length === 0) return;
      const live = currentLines.filter((l) => l.phase === "dialing");
      const pool = live.length > 0 ? live : currentLines;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      autoPickupFiredRef.current = true;
      handlePickupRef.current(pick);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [paused]);

  const totalLeads = queue.length;
  const sets = 0;
  const completed = Math.max(0, nextCursorRef.current - lineCount);

  const activeLead = queue[lines[0]?.queueIndex ?? 0]?.lead;
  const callerId = resolveCallerIdForLead(
    callerIdSettings,
    activeLead?.id,
    activeLead ? queue.find((q) => q.lead.id === activeLead.id)?.phoneDisplay ?? "" : "",
  );

  return (
    <div className="flex h-full min-h-0 gap-3 p-3">
      <QueuePanel
        items={filteredQueue}
        totalCount={totalLeads}
        completedCount={completed}
        setsCount={sets}
        activeIndices={activeQueueIndices}
        queryValue={searchQuery}
        onQueryChange={setSearchQuery}
        onSelect={(leadId) => navigate(`/leads/${leadId}?list=view:parallel-dialer`)}
      />
      <ParallelStage
        queue={queue}
        lines={lines}
        nowMs={nowMs}
        lineCount={lineCount}
        onLineCountChange={setLineCount}
        paused={paused}
        onPauseToggle={() => setPaused((p) => !p)}
        sessionElapsedSec={sessionElapsedSec}
        callerId={callerId}
        onPickup={handlePickup}
      />
    </div>
  );
}

/* ====================================================================== */
/*  QUEUE PANEL                                                           */
/* ====================================================================== */

function QueuePanel({
  items,
  totalCount,
  completedCount,
  setsCount,
  activeIndices,
  queryValue,
  onQueryChange,
  onSelect,
}: {
  items: QueueItem[];
  totalCount: number;
  completedCount: number;
  setsCount: number;
  activeIndices: Set<number>;
  queryValue: string;
  onQueryChange: (q: string) => void;
  onSelect: (leadId: string) => void;
}) {
  return (
    <aside className="glass-pane flex h-full w-[320px] shrink-0 flex-col overflow-hidden rounded-3xl">
      <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-4">
        <h2 className="text-[14px] font-semibold text-white">Queue</h2>
        <div className="flex items-center gap-1">
          <StatMini icon={<Zap size={11} />} value={setsCount} tone="emerald" title="Sets this session" />
          <StatMini icon={<Phone size={11} />} value={totalCount} tone="slate" title="Leads in queue" />
          <StatMini icon={<PhoneCall size={11} />} value={completedCount} tone="sky" title="Dials completed" />
        </div>
      </div>
      <div className="px-4 pb-2">
        <label className="relative block">
          <Search size={12} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            value={queryValue}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search the queue"
            className="w-full rounded-lg border border-white/10 bg-white/[0.04] px-7 py-1.5 text-[12.5px] text-white outline-none placeholder:text-slate-500 focus:border-[#0a84ff]"
          />
        </label>
      </div>
      <div className="flex items-center justify-between px-4 pb-2 pt-1">
        <span className="text-[11.5px] font-semibold text-slate-300">Dialing Queue</span>
        <span className="inline-flex items-center rounded-full border border-white/10 bg-white/[0.04] px-2 py-[2px] text-[10.5px] font-medium text-slate-300">
          In Order
        </span>
      </div>
      <ul className="thin-scroll min-h-0 flex-1 overflow-auto px-2 pb-3">
        {items.length === 0 && (
          <li className="py-6 text-center text-[12px] text-slate-500">No leads match.</li>
        )}
        {items.map((item, i) => (
          <QueueRow key={item.lead.id} index={i + 1} item={item} isActive={activeIndices.has(i)} onSelect={() => onSelect(item.lead.id)} />
        ))}
      </ul>
    </aside>
  );
}

function StatMini({ icon, value, tone, title }: { icon: React.ReactNode; value: number; tone: PillTone; title: string }) {
  return (
    <span
      title={title}
      className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-[2px] text-[10.5px] font-semibold tabular-nums ${PILL_CLASS[tone]}`}
    >
      {icon}
      {value}
    </span>
  );
}

function QueueRow({
  index,
  item,
  isActive,
  onSelect,
}: {
  index: number;
  item: QueueItem;
  isActive: boolean;
  onSelect: () => void;
}) {
  // Next-up (first row) gets a bright emerald badge; the rest fall back to
  // subtle glass. Every queue row shares the exact same (transparent) row
  // background now — no two-tone highlight for the active lines — only the
  // hover state tints the row.
  const badgeClass = index === 1
    ? "border-emerald-400/60 bg-emerald-500/20 text-emerald-100 shadow-[0_0_10px_-4px_rgba(52,211,153,0.6)]"
    : isActive
      ? "border-emerald-400/40 bg-emerald-500/10 text-emerald-200"
      : "border-white/10 bg-white/[0.05] text-slate-300";
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        className="flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left transition hover:bg-white/[0.04]"
      >
        <span className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular-nums ${badgeClass}`}>
          {index}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[12.5px] font-semibold text-white">{item.lead.name}</span>
          <span className="block truncate font-mono text-[11px] tabular-nums text-slate-400">{item.phoneDisplay}</span>
          <span className="mt-1 flex flex-wrap items-center gap-1">
            <span className={`inline-flex items-center rounded-full border px-1.5 py-[1px] text-[10px] font-medium ${PILL_CLASS[item.listTone]}`}>
              {item.listLabel}
            </span>
            <span className={`inline-flex items-center rounded-full border px-1.5 py-[1px] text-[10px] font-medium ${PILL_CLASS[item.sourceTone]}`}>
              {item.sourceLabel}
            </span>
          </span>
        </span>
      </button>
    </li>
  );
}

/* ====================================================================== */
/*  PARALLEL STAGE                                                        */
/* ====================================================================== */

function ParallelStage({
  queue,
  lines,
  nowMs,
  lineCount,
  onLineCountChange,
  paused,
  onPauseToggle,
  sessionElapsedSec,
  callerId,
  onPickup,
}: {
  queue: QueueItem[];
  lines: ActiveLine[];
  nowMs: number;
  lineCount: 3 | 4;
  onLineCountChange: (n: 3 | 4) => void;
  paused: boolean;
  onPauseToggle: () => void;
  sessionElapsedSec: number;
  callerId: ReturnType<typeof resolveCallerIdForLead>;
  onPickup: (line: ActiveLine) => void;
}) {
  const headline = paused ? `Paused · ${lines.length} Leads Queued` : `Calling ${lines.length} Leads`;
  const subtitle = paused ? "Press Resume to keep dialing the queue." : "You'll hear whoever answers first.";

  return (
    <section className="glass-pane flex h-full min-h-0 flex-1 flex-col overflow-hidden rounded-3xl">
      <TopControlStrip
        lineCount={lineCount}
        onLineCountChange={onLineCountChange}
        paused={paused}
        onPauseToggle={onPauseToggle}
        sessionElapsedSec={sessionElapsedSec}
        callerId={callerId}
      />
      <div className="px-8 pb-2 pt-4">
        <h1 className="text-[22px] font-semibold tracking-tight text-white">{headline}</h1>
        <p className="mt-1 text-[13px] text-slate-400">{subtitle}</p>
      </div>
      <div className="thin-scroll min-h-0 flex-1 overflow-auto px-6 pb-6">
        <div className="mx-auto max-w-3xl overflow-hidden rounded-2xl border border-white/10 bg-[#141416] shadow-[0_8px_24px_-16px_rgba(0,0,0,0.5)]">
          {lines.map((line, i) => {
            const item = queue[line.queueIndex];
            return (
              <DialingLineRow
                key={line.key}
                index={i + 1}
                line={line}
                item={item}
                nowMs={nowMs}
                paused={paused}
                divider={i < lines.length - 1}
                onPickup={() => onPickup(line)}
              />
            );
          })}
        </div>
        <p className="mx-auto mt-4 max-w-3xl text-center text-[11px] text-slate-500">
          Lines auto-cycle to the next queue lead after {LINE_DURATION_SEC} s with no answer. The first line to connect drops the others and opens their lead page automatically.
        </p>
      </div>
    </section>
  );
}

function TopControlStrip({
  lineCount,
  onLineCountChange,
  paused,
  onPauseToggle,
  sessionElapsedSec,
  callerId,
}: {
  lineCount: 3 | 4;
  onLineCountChange: (n: 3 | 4) => void;
  paused: boolean;
  onPauseToggle: () => void;
  sessionElapsedSec: number;
  callerId: ReturnType<typeof resolveCallerIdForLead>;
}) {
  const country = callerId.number?.country ?? callerId.autoCountry;
  const flag = country === "UK" ? "🇬🇧" : "🇺🇸";
  const autoLabel = callerId.isManual ? "Manual" : "Auto Change Number";
  const autoToneClass = callerId.isManual
    ? "border-amber-400/40 bg-amber-500/10 text-amber-100"
    : "border-emerald-400/40 bg-emerald-500/10 text-emerald-100";

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/5 bg-white/[0.02] px-6 py-3">
      <div className="flex items-center gap-2">
        <span className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-[2px] text-[11.5px] font-semibold ${paused ? "border-amber-400/40 bg-amber-500/10 text-amber-100" : "border-emerald-400/40 bg-emerald-500/10 text-emerald-100"}`}>
          <span className={`inline-block h-1.5 w-1.5 rounded-full ${paused ? "bg-amber-300" : "animate-pulse bg-emerald-300"}`} />
          {paused ? "Paused" : "Ready"} · {formatMinSec(sessionElapsedSec)}
        </span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <LineCountToggle value={lineCount} onChange={onLineCountChange} />
        <button
          type="button"
          onClick={onPauseToggle}
          className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[11.5px] font-semibold text-slate-200 hover:border-white/20"
        >
          {paused ? <Play size={11} /> : <Pause size={11} />}
          {paused ? "Resume" : "Pause"}
        </button>
        <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-[2px] text-[11px] font-semibold ${autoToneClass}`} title={callerId.number ? `${flag} ${callerId.number.display}` : "No active Caller ID"}>
          {flag} {autoLabel}
        </span>
      </div>
    </div>
  );
}

function LineCountToggle({ value, onChange }: { value: 3 | 4; onChange: (n: 3 | 4) => void }) {
  return (
    <div className="inline-flex items-center overflow-hidden rounded-full border border-white/10 bg-white/[0.04] text-[11px] font-semibold">
      {([3, 4] as const).map((n) => (
        <button
          key={n}
          type="button"
          onClick={() => onChange(n)}
          className={`px-2.5 py-1 transition ${value === n ? "bg-emerald-500/20 text-emerald-100" : "text-slate-300 hover:text-white"}`}
          aria-pressed={value === n}
        >
          {n} Lines
        </button>
      ))}
    </div>
  );
}

/* ====================================================================== */
/*  DIALING LINE ROW                                                      */
/* ====================================================================== */

function DialingLineRow({
  index,
  line,
  item,
  nowMs,
  paused,
  divider,
  onPickup,
}: {
  index: number;
  line: ActiveLine;
  item: QueueItem | undefined;
  nowMs: number;
  paused: boolean;
  divider: boolean;
  onPickup: () => void;
}) {
  if (!item) return null;

  const elapsedMs = paused && line.phase !== "cycling" ? LINE_DURATION_SEC * 1000 * 0 : nowMs - line.startAtMs;
  const elapsedSec = Math.max(0, Math.floor(elapsedMs / 1000));
  const progress = Math.min(1, elapsedMs / (LINE_DURATION_SEC * 1000));
  const cycling = line.phase === "cycling";

  // Subtle, flat, low-opacity green fill that grows left-to-right. No
  // leading-edge bar or glow — just a barely-there tint so the motion
  // reads without ever dominating the row.
  const fillStyle: React.CSSProperties = {
    width: `${(cycling ? 1 : progress) * 100}%`,
    background: "rgba(52, 211, 153, 0.06)",
    transition: cycling ? "none" : "width 120ms linear",
  };

  const statusLabel = cycling
    ? "No Answer · Cycling Next"
    : paused
      ? "Paused"
      : elapsedSec >= LINE_DURATION_SEC - 4
        ? "Dialing · Ringing Out"
        : "Dialing...";

  const statusCls = cycling
    ? "text-rose-200"
    : paused
      ? "text-amber-200"
      : "text-emerald-200";

  // Clicking the row is a simulated instant pickup — no explicit Pick Up
  // button anywhere. Cursor hints the row is clickable; a parent timer
  // also auto-answers one line after a realistic ringing beat.
  return (
    <div
      className={`relative overflow-hidden ${divider ? "border-b border-white/5" : ""} ${cycling ? "bg-rose-500/[0.03]" : ""}`}
    >
      <div className="pointer-events-none absolute inset-y-0 left-0" style={fillStyle} aria-hidden />

      <button
        type="button"
        onClick={onPickup}
        className="relative z-10 flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition hover:bg-white/[0.02]"
        aria-label={`Pick up call to ${item.lead.name}`}
      >
        <span className="relative shrink-0">
          <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-white/[0.05] text-slate-200">
            <PhoneIncoming size={16} />
          </span>
          <span className="absolute -right-1 -top-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-white/10 bg-black text-[9.5px] font-semibold tabular-nums text-slate-200">
            {index}
          </span>
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-3">
          <AudioLines size={14} className={cycling ? "shrink-0 text-rose-300" : "shrink-0 text-emerald-300 animate-pulse"} />
          <span className="min-w-0">
            <span className="block truncate text-[13.5px] font-semibold text-white">{item.lead.name}</span>
            <span className="block truncate font-mono text-[11.5px] tabular-nums text-slate-400">{item.phoneDisplay}</span>
          </span>
        </span>
        <span className="hidden min-w-0 flex-shrink items-center gap-1 md:inline-flex">
          <span className={`inline-flex items-center rounded-full border px-2 py-[2px] text-[10.5px] font-medium ${PILL_CLASS[item.sourceTone]}`}>
            {item.sourceLabel}
          </span>
          <span className={`hidden lg:inline-flex items-center rounded-full border px-2 py-[2px] text-[10.5px] font-medium ${PILL_CLASS[item.listTone]}`}>
            {item.listLabel}
          </span>
        </span>
        <span className="flex shrink-0 flex-col items-end gap-0.5 pl-3 text-right">
          <span className="font-mono text-[13.5px] font-semibold tabular-nums text-white">
            {formatMinSec(elapsedSec)}
          </span>
          <span className={`text-[10.5px] font-medium ${statusCls}`}>
            {statusLabel}
          </span>
        </span>
      </button>
    </div>
  );
}

/* ====================================================================== */
/*  helpers                                                                */
/* ====================================================================== */

function formatMinSec(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s < 10 ? "0" : ""}${s}`;
}

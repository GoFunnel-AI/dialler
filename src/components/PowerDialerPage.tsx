import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  BookmarkPlus,
  CalendarCheck2,
  CalendarClock,
  CalendarPlus,
  Check,
  CircleSlash,
  Clock,
  Lock,
  MapPin,
  MessageSquare,
  Pause,
  Phone,
  PhoneCall,
  PhoneOff,
  Play,
  SkipForward,
  Target,
  Voicemail,
  X,
} from "lucide-react";
import { useCrm } from "../state/CrmContext";
import { clearSession, readSession } from "../lib/powerDialerStore";
import { setCallActive } from "../lib/notificationSounds";
import { localTimeString, tzForPhone, withinCallWindow } from "../lib/leadTz";
import { formatRowWhen } from "../lib/format";
import { Avatar, PILL_BASE, pillToneClass } from "./ui";
import { BookPanel } from "./BookPanel";
import type { Activity, Lead } from "../types";

type Phase = "ringing" | "connected" | "wrap" | "countdown" | "skipped" | "complete" | "cooldown";

type Disposition =
  | "no-answer"
  | "voicemail"
  | "booked"
  | "callback"
  | "not-interested"
  | "wrong-number"
  | "dnc";

interface DispositionConfig {
  id: Disposition;
  label: string;
  outcome: Activity["outcome"];
  isPickup: boolean;
  isSet: boolean;
  shortcut: string;
  tone: "neutral" | "good" | "warn" | "bad";
}

const DISPOSITIONS: DispositionConfig[] = [
  { id: "no-answer", label: "No Answer", outcome: "attempted", isPickup: false, isSet: false, shortcut: "1", tone: "neutral" },
  { id: "voicemail", label: "Voicemail", outcome: "voicemail", isPickup: false, isSet: false, shortcut: "2", tone: "neutral" },
  { id: "booked", label: "Booked / Set", outcome: "answered", isPickup: true, isSet: true, shortcut: "3", tone: "good" },
  { id: "callback", label: "Callback", outcome: "answered", isPickup: true, isSet: false, shortcut: "4", tone: "warn" },
  { id: "not-interested", label: "Not Interested", outcome: "answered", isPickup: true, isSet: false, shortcut: "5", tone: "bad" },
  { id: "wrong-number", label: "Wrong Number", outcome: "answered", isPickup: true, isSet: false, shortcut: "6", tone: "bad" },
  { id: "dnc", label: "DNC", outcome: "answered", isPickup: true, isSet: false, shortcut: "7", tone: "bad" },
];

const COUNTDOWN_MS = 3000;
const SKIP_MS = 1500;

export function PowerDialerPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const { state, updateLead, logDial, logSummitSet, touchDial, setOnCall, markPickup, markNurture, sendFirstDialSms, canClaimNow } = useCrm();
  const me = state.session.signedInAs ?? "Raff Talbot";

  const sessionId = params.get("session") ?? "";
  const seed = useMemo(() => (sessionId ? readSession(sessionId) : undefined), [sessionId]);

  // When a reload loses the in-memory session, send the user back to leads.
  useEffect(() => {
    if (!seed) {
      const t = window.setTimeout(() => navigate("/leads", { replace: true }), 10);
      return () => window.clearTimeout(t);
    }
    return;
  }, [seed, navigate]);

  const [idx, setIdx] = useState(0);
  const [phase, setPhase] = useState<Phase>("ringing");

  // Suppress notification chimes while actually on a call so the user isn't
  // distracted mid-conversation; toasts still show up visually. Also flip the
  // CRM's onCall flag so the 10-min idle signout is paused for the whole time
  // the call is active (ringing or connected). When the phase leaves the call,
  // the timer resets so the full 10 minutes starts fresh.
  useEffect(() => {
    const active = phase === "ringing" || phase === "connected";
    setCallActive(active);
    setOnCall(active);
    return () => {
      setCallActive(false);
      setOnCall(false);
    };
  }, [phase, setOnCall]);

  // Defence in depth: even with onCall paused, keep refreshing the dial
  // stamp every minute while on a call in case anything else clears it.
  useEffect(() => {
    if (phase !== "ringing" && phase !== "connected") return;
    touchDial();
    const t = window.setInterval(() => touchDial(), 60_000);
    return () => window.clearInterval(t);
  }, [phase, touchDial]);

  // Pause / Resume counts as dialer activity: the user is still at their desk.
  const togglePaused = useCallback(() => {
    touchDial();
    setPaused((p) => !p);
  }, [touchDial]);

  const handleNoteChange = useCallback(
    (value: string) => {
      setNote(value);
      touchDial();
    },
    [touchDial],
  );
  const [paused, setPaused] = useState(false);
  const [overrides, setOverrides] = useState<Set<string>>(() => new Set());
  const [note, setNote] = useState("");
  const [countdown, setCountdown] = useState(COUNTDOWN_MS / 1000);
  const [stats, setStats] = useState({ dials: 0, pickups: 0, sets: 0 });
  const [skipReason, setSkipReason] = useState<string | null>(null);
  const [pickupMarked, setPickupMarked] = useState(false);
  const [autoSmsNotice, setAutoSmsNotice] = useState<string | null>(null);
  const [showBook, setShowBook] = useState(false);
  const startAtRef = useRef(Date.now());
  const [nowTs, setNowTs] = useState(() => Date.now());
  const ringTimerRef = useRef<number | null>(null);
  const skipTimerRef = useRef<number | null>(null);
  const countdownTimerRef = useRef<number | null>(null);

  const total = seed?.leadIds.length ?? 0;
  const leadId = seed?.leadIds[idx];
  const lead = leadId ? state.leads.find((l) => l.id === leadId) : undefined;

  const latestActivity = useMemo(() => {
    if (!lead) return undefined;
    return [...state.activities]
      .filter((a) => a.leadId === lead.id)
      .sort((a, b) => +new Date(b.at) - +new Date(a.at))[0];
  }, [lead, state.activities]);

  const contact = useMemo(
    () => (lead ? state.contacts.find((c) => c.leadId === lead.id) : undefined),
    [lead, state.contacts],
  );

  const tz = useMemo(() => tzForPhone(contact?.phone), [contact?.phone]);
  const localTime = useMemo(() => localTimeString(tz, new Date(nowTs)), [tz, nowTs]);
  const inWindow = useMemo(() => withinCallWindow(tz, new Date(nowTs)), [tz, nowTs]);
  const cooldownUntil = lead ? state.session.cooldowns[lead.id] : undefined;
  const cooldownLeft = cooldownUntil ? Math.max(0, Math.ceil((new Date(cooldownUntil).getTime() - nowTs) / 1000)) : 0;

  const clearAllTimers = useCallback(() => {
    if (ringTimerRef.current) {
      window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = null;
    }
    if (skipTimerRef.current) {
      window.clearTimeout(skipTimerRef.current);
      skipTimerRef.current = null;
    }
    if (countdownTimerRef.current) {
      window.clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
  }, []);

  const advance = useCallback(() => {
    if (!seed) return;
    clearAllTimers();
    setNote("");
    setSkipReason(null);
    setPickupMarked(false);
    setAutoSmsNotice(null);
    touchDial();
    if (idx + 1 >= total) {
      setPhase("complete");
      return;
    }
    setIdx((v) => v + 1);
    setPhase("ringing");
  }, [seed, idx, total, clearAllTimers, touchDial]);

  const goBack = useCallback(() => {
    clearAllTimers();
    setNote("");
    setSkipReason(null);
    setPickupMarked(false);
    setAutoSmsNotice(null);
    touchDial();
    setIdx((v) => Math.max(0, v - 1));
    setPhase("ringing");
  }, [clearAllTimers, touchDial]);

  const endSession = useCallback(() => {
    clearAllTimers();
    if (sessionId) clearSession(sessionId);
    navigate(`/views/${encodeURIComponent(seed?.listKey.replace(/^view:/, "") ?? "")}` || "/leads");
  }, [clearAllTimers, sessionId, navigate, seed]);

  // Session timer tick.
  useEffect(() => {
    const t = window.setInterval(() => setNowTs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, []);

  // Phase: handle entry per phase for the current lead.
  useEffect(() => {
    if (!lead || !seed) return;
    clearAllTimers();
    const overridden = overrides.has(lead.id);

    // Auto-skip DNC / outside calling window / cooldown.
    if (lead.dnc && !overridden) {
      setPhase("skipped");
      setSkipReason("Do Not Call");
      if (!paused) {
        skipTimerRef.current = window.setTimeout(() => advance(), SKIP_MS);
      }
      return;
    }
    if (!inWindow && !overridden) {
      setPhase("skipped");
      setSkipReason(`Outside calling window (local ${localTime})`);
      if (!paused) {
        skipTimerRef.current = window.setTimeout(() => advance(), SKIP_MS);
      }
      return;
    }
    if (cooldownLeft > 0 && !overridden) {
      setPhase("cooldown");
      setSkipReason(`Whisperflow cooldown · ${cooldownLeft}s left`);
      if (!paused) {
        skipTimerRef.current = window.setTimeout(() => advance(), SKIP_MS);
      }
      return;
    }
    // Exclusive-lock skip: another setter has an active first-dial or
    // nurture claim. Raff signed off on one-setter-per-lead for 30 min.
    if (!overridden && !canClaimNow(lead.id)) {
      const lockedTo = lead.firstDialBy ?? lead.nurtureClaimedBy ?? "another setter";
      setPhase("skipped");
      setSkipReason(`Locked to ${lockedTo} · exclusive for 30 min`);
      if (!paused) {
        skipTimerRef.current = window.setTimeout(() => advance(), SKIP_MS);
      }
      return;
    }

    // Ring simulation: we no longer auto-transition to wrap. Raff signed off
    // on the setter having to explicitly press Picked Up or No Answer so dials
    // can't be fluffed. The ring just stays live until the user decides.
    if (phase === "ringing") {
      // nothing automated — user must press a button.
    }

    return () => clearAllTimers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idx, phase, paused, lead?.id, inWindow, cooldownLeft]);

  // Countdown ticks.
  useEffect(() => {
    if (phase !== "countdown" || paused) return;
    setCountdown(COUNTDOWN_MS / 1000);
    countdownTimerRef.current = window.setInterval(() => {
      setCountdown((c) => {
        if (c <= 0.1) return 0;
        return Math.max(0, c - 0.1);
      });
    }, 100);
    const t = window.setTimeout(() => advance(), COUNTDOWN_MS);
    return () => {
      window.clearTimeout(t);
      if (countdownTimerRef.current) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
      }
    };
  }, [phase, paused, advance]);

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      if (phase === "wrap") {
        const disp = DISPOSITIONS.find((d) => d.shortcut === event.key);
        if (disp) {
          event.preventDefault();
          chooseDisposition(disp);
          return;
        }
      }
      if (event.key === " ") {
        event.preventDefault();
        togglePaused();
      } else if (event.key === "ArrowRight" || event.key === "s") {
        if (phase === "ringing" || phase === "connected") return; // locked
        event.preventDefault();
        advance();
      } else if (event.key === "ArrowLeft" || event.key === "b") {
        event.preventDefault();
        goBack();
      } else if (event.key === "Escape") {
        event.preventDefault();
        endSession();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, advance, goBack, endSession, togglePaused]);

  function chooseDisposition(disp: DispositionConfig) {
    if (!lead) return;
    // If pickupMarked, the pickup was already logged; this disposition is the
    // follow-up outcome. We still record a thin disposition activity so note
    // + metrics work, but with duration=0 to avoid double-counting pickup time.
    const result = logDial({
      leadId: lead.id,
      outcome: pickupMarked ? "answered" : disp.outcome,
      durationSec: pickupMarked ? 0 : disp.isPickup ? 45 + Math.floor(Math.random() * 60) : 0,
      mode: "outbound",
    });
    if (result.ok) {
      touchDial();
      if (disp.isSet) {
        logSummitSet(me, lead.name);
      }
      if (disp.id === "dnc") {
        updateLead(lead.id, { dnc: true });
      }
      setStats((prev) => ({
        dials: prev.dials + 1,
        // Pickup rate is already counted when "Picked Up" was pressed; avoid
        // double-counting here.
        pickups: prev.pickups + (pickupMarked ? 0 : disp.isPickup ? 1 : 0),
        sets: prev.sets + (disp.isSet ? 1 : 0),
      }));
    }
    setPhase("countdown");
  }

  function onPickedUp() {
    if (!lead) return;
    markPickup(lead.id);
    setPickupMarked(true);
    setStats((prev) => ({ ...prev, pickups: prev.pickups + 1 }));
    setPhase("wrap");
    touchDial();
  }

  function onNoAnswer(outcome: "attempted" | "voicemail") {
    if (!lead) return;
    // Record the no-pickup dial.
    logDial({ leadId: lead.id, outcome, durationSec: 0, mode: "outbound" });
    setStats((prev) => ({ ...prev, dials: prev.dials + 1 }));

    // If this is a brand-new lead (no prior outbound activity from us), fire
    // the first-dial auto SMS + 30-min exclusive lock.
    const priorOutbound = state.activities.some(
      (a) => a.leadId === lead.id && (a.kind === "sms" || (a.kind === "call" && a.direction === "outbound")),
    );
    if (!priorOutbound) {
      sendFirstDialSms(lead.id);
      const firstName = lead.name.split(/\s+/)[0] ?? lead.name;
      const resource = lead.optInResource || "the resource";
      setAutoSmsNotice(`Hey ${firstName}, saw you just opted in for ${resource}. I'll give you a call within the next 30 minutes.`);
    }
    setPhase("countdown");
    touchDial();
  }

  function onNurture() {
    if (!lead) return;
    markNurture(lead.id);
    setPhase("countdown");
    touchDial();
  }

  if (!seed) {
    return (
      <div className="flex h-full items-center justify-center p-10 text-slate-400">No active power dialer session.</div>
    );
  }

  const sessionSec = Math.floor((nowTs - startAtRef.current) / 1000);
  const timerStr = fmtDuration(sessionSec);

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-black text-[13px] text-white">
      {/* Top bar */}
      <div className="flex shrink-0 items-center gap-4 border-b border-white/10 bg-[#141416] px-5 py-3">
        <button
          type="button"
          onClick={endSession}
          className="pill-button flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] text-white"
        >
          <ArrowLeft size={14} /> End Session
        </button>
        <div className="flex items-baseline gap-2 min-w-0">
          <span className="truncate text-[14px] font-semibold">{seed.listTitle}</span>
          <span className="text-[11px] text-slate-500">· Power Dialer</span>
        </div>
        <span className="ml-3 rounded-full bg-white/[0.06] px-2.5 py-1 text-[12px] font-semibold tabular-nums text-slate-300">
          Lead {Math.min(idx + 1, total)} of {total}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <Stat icon={<PhoneCall size={13} className="text-sky-400" />} label="Dials" value={stats.dials} />
          <Stat icon={<Phone size={13} className="text-amber-300" />} label="Pickups" value={stats.pickups} />
          <Stat icon={<Target size={13} className="text-emerald-400" />} label="Sets" value={stats.sets} />
          <Stat icon={<Clock size={13} className="text-slate-400" />} label="Session" value={timerStr} />
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-[1fr_280px] gap-0">
        {/* Main column */}
        <div className="relative flex min-h-0 flex-col overflow-auto p-6">
          {phase === "complete" ? (
            <CompleteCard stats={stats} onEnd={endSession} />
          ) : lead ? (
            <>
              <LeadCard
                lead={lead}
                phone={contact?.phone ?? ""}
                localTime={localTime}
                inWindow={inWindow}
                latest={latestActivity}
                phase={phase}
                paused={paused}
                skipReason={skipReason}
                now={nowTs}
              />

              {(phase === "ringing" || phase === "connected") && (
                <RingingActions
                  onPickedUp={onPickedUp}
                  onAttempted={() => onNoAnswer("attempted")}
                  onVoicemail={() => onNoAnswer("voicemail")}
                  onNurture={onNurture}
                  onBook={() => setShowBook(true)}
                  pickupMarked={pickupMarked}
                />
              )}
              {autoSmsNotice && (
                <AutoSmsBanner text={autoSmsNotice} onDismiss={() => setAutoSmsNotice(null)} />
              )}
              {phase === "wrap" && (
                <DispositionPanel
                  note={note}
                  onNoteChange={handleNoteChange}
                  onPick={chooseDisposition}
                  onNurture={onNurture}
                  onBook={() => setShowBook(true)}
                  pickupMarked={pickupMarked}
                />
              )}
              {phase === "countdown" && (
                <CountdownPanel seconds={countdown} onAdvanceNow={advance} paused={paused} />
              )}
              {(phase === "skipped" || phase === "cooldown") && (
                <SkipPanel
                  reason={skipReason ?? "Skipping"}
                  onSkipNow={advance}
                  onDialAnyway={() => {
                    if (!lead) return;
                    setOverrides((prev) => new Set(prev).add(lead.id));
                    setPhase("ringing");
                  }}
                  paused={paused}
                />
              )}
            </>
          ) : null}

          {/* Session controls */}
          <div className="sticky bottom-0 mt-6 flex items-center gap-2 border-t border-white/10 bg-black/70 py-3 backdrop-blur">
            <button
              type="button"
              onClick={togglePaused}
              className="pill-button flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] text-white"
            >
              {paused ? <Play size={14} /> : <Pause size={14} />}
              {paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              onClick={goBack}
              className="rounded-full border border-white/15 px-3 py-1.5 text-[12px] text-slate-200 hover:border-white/25 hover:text-white"
              disabled={idx === 0}
            >
              <ArrowLeft size={13} className="mr-1 inline" /> Back
            </button>
            <button
              type="button"
              onClick={advance}
              className="rounded-full border border-white/15 px-3 py-1.5 text-[12px] text-slate-200 hover:border-white/25 hover:text-white disabled:cursor-not-allowed disabled:border-white/5 disabled:text-slate-600"
              disabled={phase === "ringing" || phase === "connected"}
              title={
                phase === "ringing" || phase === "connected"
                  ? "Resolve the call first — Picked Up or a no-answer disposition"
                  : "Skip to the next lead"
              }
            >
              Skip <SkipForward size={13} className="ml-1 inline" />
            </button>
            <span className="ml-auto text-[11px] text-slate-500">
              Space pause · ← back · 1–7 dispositions · Esc end
            </span>
          </div>
        </div>

        {showBook && lead && (
          <BookPanel lead={lead} contact={contact} onClose={() => setShowBook(false)} />
        )}

        {/* Upcoming column */}
        <aside className="min-h-0 border-l border-white/10 bg-[#101012] p-3">
          <p className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Up next
          </p>
          <ul className="flex flex-col gap-1 overflow-auto">
            {seed.leadIds.slice(idx + 1, idx + 10).map((id, i) => {
              const upcoming = state.leads.find((l) => l.id === id);
              if (!upcoming) return null;
              return (
                <li
                  key={id}
                  className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-[12px] text-slate-300"
                >
                  <span className="w-5 text-[10px] text-slate-500 tabular-nums">{idx + 2 + i}</span>
                  <Avatar name={upcoming.name} size={22} />
                  <span className="min-w-0 flex-1 truncate">{upcoming.name}</span>
                  {upcoming.dnc && <CircleSlash size={12} className="text-red-400" />}
                </li>
              );
            })}
            {idx + 1 >= total && (
              <li className="px-2 py-2 text-[12px] text-slate-500">Last lead in the list.</li>
            )}
          </ul>
        </aside>
      </div>
    </div>
  );
}

function Stat({ icon, label, value }: { icon: React.ReactNode; label: string; value: number | string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2 py-1 text-[12px] text-slate-300">
      {icon}
      <span className="font-semibold tabular-nums text-white">{value}</span>
      <span className="text-[10px] uppercase tracking-wide text-slate-500">{label}</span>
    </span>
  );
}

function LeadCard({
  lead,
  phone,
  localTime,
  inWindow,
  latest,
  phase,
  paused,
  skipReason,
  now,
}: {
  lead: Lead;
  phone: string;
  localTime: string;
  inWindow: boolean;
  latest?: Activity;
  phase: Phase;
  paused: boolean;
  skipReason: string | null;
  now: number;
}) {
  const firstDialLeft = lead.firstDialUntil ? Math.max(0, new Date(lead.firstDialUntil).getTime() - now) : 0;
  const nurtureLeft = lead.nurtureClaimedUntil ? Math.max(0, new Date(lead.nurtureClaimedUntil).getTime() - now) : 0;
  const lock =
    firstDialLeft > 0
      ? { kind: "first-dial" as const, by: lead.firstDialBy, ms: firstDialLeft }
      : nurtureLeft > 0
        ? { kind: "nurture" as const, by: lead.nurtureClaimedBy, ms: nurtureLeft }
        : null;
  const status =
    phase === "ringing"
      ? paused
        ? "Paused — press Resume to dial"
        : "Dialing…"
      : phase === "connected"
        ? "Connected — on call"
        : phase === "wrap"
          ? "Wrap-up"
          : phase === "cooldown"
            ? skipReason ?? "Cooldown"
            : phase === "skipped"
              ? skipReason ?? "Skipping"
              : "";

  const statusTone =
    phase === "connected"
      ? "text-emerald-300"
      : phase === "ringing"
        ? "text-sky-300"
        : phase === "skipped" || phase === "cooldown"
          ? "text-amber-300"
          : "text-slate-200";

  return (
    <section className="glass-pane rounded-3xl p-5">
      <div className="flex items-start gap-4">
        <Avatar name={lead.name} size={56} rounded="lg" />
        <div className="min-w-0 flex-1">
          <h2 className="text-[20px] font-semibold text-white">{lead.name}</h2>
          <p className="text-[13px] text-slate-400">
            {lead.serviceInterested} · {lead.source}
            {lead.sourceDetail ? ` · ${lead.sourceDetail}` : ""}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-slate-300">
            <span className="inline-flex items-center gap-1.5 rounded-md bg-white/[0.06] px-2 py-1 text-[12px]">
              <Phone size={12} className="text-sky-300" /> {phone || "No phone"}
            </span>
            <span className={`inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] ${inWindow ? "bg-white/[0.06] text-slate-200" : "bg-amber-500/15 text-amber-200"}`}>
              <MapPin size={12} /> Local {localTime}
            </span>
            {lead.dnc && (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-red-500/15 px-2 py-1 text-[12px] font-semibold text-red-300">
                <CircleSlash size={12} /> DNC
              </span>
            )}
            {lock && (
              <span
                className={`${PILL_BASE} ${pillToneClass(lock.kind === "first-dial" ? "amber" : "emerald")} inline-flex items-center gap-1`}
                title={lock.kind === "first-dial" ? "First-dial exclusive — 30 min" : "Nurture claim — 30 min"}
              >
                <Lock size={11} />
                {lock.by ?? "Setter"} · {fmtDuration(Math.round(lock.ms / 1000))} left
              </span>
            )}
          </div>
        </div>
        <div className={`flex items-center gap-2 text-[13px] font-semibold ${statusTone}`}>
          {phase === "ringing" && <PhoneCall size={16} className="animate-pulse" />}
          {phase === "connected" && <PhoneCall size={16} />}
          {phase === "wrap" && <PhoneOff size={16} />}
          {phase === "skipped" && <SkipForward size={16} />}
          {phase === "cooldown" && <Clock size={16} />}
          <span>{status}</span>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3">
        <InfoTile label="Last activity">
          {latest ? (
            <>
              <span className="block text-[13px] text-white">{labelFor(latest)}</span>
              <span className="text-[11px] text-slate-500">{formatRowWhen(latest.at)}</span>
            </>
          ) : (
            <span className="text-slate-500">No activity yet</span>
          )}
        </InfoTile>
        <InfoTile label="Notes">
          <span className="line-clamp-3 text-[13px] text-slate-200">
            {lead.description || "No notes on file."}
          </span>
        </InfoTile>
      </div>
    </section>
  );
}

function InfoTile({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
      <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{label}</p>
      {children}
    </div>
  );
}

function RingingActions({
  onPickedUp,
  onAttempted,
  onVoicemail,
  onNurture,
  onBook,
  pickupMarked,
}: {
  onPickedUp: () => void;
  onAttempted: () => void;
  onVoicemail: () => void;
  onNurture: () => void;
  onBook: () => void;
  pickupMarked: boolean;
}) {
  return (
    <section className="mt-4 rounded-3xl border border-white/10 bg-[#141416] p-4">
      <p className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        Resolve the call — no advance until Picked Up or no-answer
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onPickedUp}
          disabled={pickupMarked}
          className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-[13px] font-semibold text-white shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-emerald-500/40"
        >
          <PhoneCall size={14} /> {pickupMarked ? "Pickup recorded — pick a disposition →" : "Picked Up"}
        </button>
        <button
          type="button"
          onClick={onAttempted}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-2 text-[13px] font-semibold text-slate-100 hover:bg-white/[0.15]"
        >
          <PhoneOff size={14} /> No Answer
        </button>
        <button
          type="button"
          onClick={onVoicemail}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] px-3.5 py-2 text-[13px] font-semibold text-slate-100 hover:bg-white/[0.15]"
        >
          <Voicemail size={14} /> Voicemail
        </button>
        <div className="mx-2 w-px self-stretch bg-white/10" />
        <button
          type="button"
          onClick={onNurture}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-2 text-[12px] text-slate-200 hover:border-white/25 hover:text-white"
          title="Tag as callback / nurture (30-min lock to you)"
        >
          <BookmarkPlus size={13} /> Nurture / Callback
        </button>
        <button
          type="button"
          onClick={onBook}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-2 text-[12px] text-slate-200 hover:border-white/25 hover:text-white"
          title="Open the Calendly booking panel"
        >
          <CalendarPlus size={13} /> Book
        </button>
      </div>
    </section>
  );
}

function AutoSmsBanner({ text, onDismiss }: { text: string; onDismiss: () => void }) {
  return (
    <section className="mt-3 flex items-start gap-3 rounded-2xl border border-sky-400/30 bg-sky-500/10 px-4 py-3 text-[12px] text-sky-100">
      <MessageSquare size={14} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1">
        <p className="mb-1 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-sky-200/80">
          Auto SMS sent · 30-min first-dial lock
        </p>
        <p className="leading-5 text-sky-50">{text}</p>
      </div>
      <button type="button" onClick={onDismiss} aria-label="Dismiss" className="shrink-0 rounded p-1 text-sky-200/80 hover:bg-white/10 hover:text-white">
        <X size={14} />
      </button>
    </section>
  );
}

function DispositionPanel({
  note,
  onNoteChange,
  onPick,
  onNurture,
  onBook,
  pickupMarked,
}: {
  note: string;
  onNoteChange: (v: string) => void;
  onPick: (disp: DispositionConfig) => void;
  onNurture: () => void;
  onBook: () => void;
  pickupMarked: boolean;
}) {
  // If Picked Up was already recorded, hide the two no-answer dispositions —
  // they don't make sense anymore.
  const options = pickupMarked ? DISPOSITIONS.filter((d) => d.isPickup) : DISPOSITIONS;
  return (
    <section className="glass-pane mt-4 rounded-3xl p-5">
      <p className="mb-3 flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
        {pickupMarked ? <><Check size={11} className="text-emerald-400" /> Pickup recorded · pick a disposition</> : "How did the call go?"}
      </p>
      <div className="flex flex-wrap gap-2">
        {options.map((disp) => (
          <button
            key={disp.id}
            type="button"
            onClick={() => onPick(disp)}
            className={`flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold text-white ${toneClass(disp.tone)}`}
          >
            <span className="opacity-80">
              {disp.id === "voicemail" ? <Voicemail size={13} /> : disp.id === "booked" ? <CalendarCheck2 size={13} /> : null}
            </span>
            <span>{disp.label}</span>
            <kbd className="ml-1 rounded border border-white/20 bg-black/20 px-1 text-[10px] text-white/70">
              {disp.shortcut}
            </kbd>
          </button>
        ))}
        <div className="mx-1 w-px self-stretch bg-white/10" />
        <button
          type="button"
          onClick={onNurture}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-[12px] text-slate-200 hover:border-white/25 hover:text-white"
        >
          <BookmarkPlus size={12} /> Nurture / Callback
        </button>
        <button
          type="button"
          onClick={onBook}
          className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1.5 text-[12px] text-slate-200 hover:border-white/25 hover:text-white"
        >
          <CalendarPlus size={12} /> Book
        </button>
      </div>
      <textarea
        value={note}
        onChange={(e) => onNoteChange(e.target.value)}
        placeholder="Quick note (optional) — carries into the next phase."
        className="mt-4 w-full resize-none rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[12px] text-white outline-none placeholder:text-slate-500 focus:border-sky-400/50"
        rows={2}
      />
    </section>
  );
}

function CountdownPanel({
  seconds,
  onAdvanceNow,
  paused,
}: {
  seconds: number;
  onAdvanceNow: () => void;
  paused: boolean;
}) {
  const pct = Math.max(0, Math.min(1, seconds / (COUNTDOWN_MS / 1000)));
  return (
    <section className="glass-pane mt-4 flex items-center gap-4 rounded-3xl p-4 text-[12px] text-slate-300">
      <div className="flex-1">
        <p className="mb-1 flex items-center gap-2 text-[12px] font-semibold text-white">
          {paused ? "Paused" : `Next lead in ${seconds.toFixed(1)}s`}
        </p>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full bg-sky-400 transition-[width] duration-100 ease-linear"
            style={{ width: `${pct * 100}%` }}
          />
        </div>
      </div>
      <button
        type="button"
        onClick={onAdvanceNow}
        className="pill-button rounded-full px-3 py-1.5 text-[12px] text-white"
      >
        Next now <SkipForward size={12} className="ml-1 inline" />
      </button>
    </section>
  );
}

function SkipPanel({
  reason,
  onSkipNow,
  onDialAnyway,
  paused,
}: {
  reason: string;
  onSkipNow: () => void;
  onDialAnyway: () => void;
  paused: boolean;
}) {
  return (
    <section className="mt-4 flex items-center gap-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-[12px] text-amber-100">
      <CircleSlash size={16} className="shrink-0" />
      <span className="flex-1">{reason}</span>
      {!paused && <span className="text-[11px] text-amber-200/80">Auto-advancing…</span>}
      <button
        type="button"
        onClick={onDialAnyway}
        className="rounded-full border border-amber-200/60 px-3 py-1 text-[12px] font-semibold text-amber-50 hover:border-amber-200"
      >
        Dial anyway
      </button>
      <button
        type="button"
        onClick={onSkipNow}
        className="rounded-full border border-amber-200/40 px-3 py-1 text-[12px] text-amber-100 hover:border-amber-200/80"
      >
        Skip now
      </button>
    </section>
  );
}

function CompleteCard({ stats, onEnd }: { stats: { dials: number; pickups: number; sets: number }; onEnd: () => void }) {
  return (
    <section className="glass-pane mt-4 rounded-3xl p-6 text-center">
      <CalendarClock size={32} className="mx-auto text-emerald-300" />
      <h2 className="mt-3 text-[18px] font-semibold text-white">Session complete</h2>
      <p className="mt-1 text-[13px] text-slate-400">
        {stats.dials} dials · {stats.pickups} pickups · {stats.sets} sets
      </p>
      <button
        type="button"
        onClick={onEnd}
        className="pill-button mt-5 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] text-white"
      >
        <X size={14} /> Close session
      </button>
    </section>
  );
}

function toneClass(tone: DispositionConfig["tone"]): string {
  if (tone === "good") return "bg-emerald-500/90 hover:bg-emerald-500";
  if (tone === "warn") return "bg-amber-500/80 hover:bg-amber-500";
  if (tone === "bad") return "bg-red-500/80 hover:bg-red-500";
  return "bg-white/[0.08] text-slate-100 hover:bg-white/[0.15]";
}

function labelFor(activity: Activity): string {
  if (activity.kind === "call") return `Call · ${activity.outcome ?? "attempted"}`;
  if (activity.kind === "sms") return activity.direction === "inbound" ? "SMS reply" : "SMS sent";
  if (activity.kind === "email") return activity.direction === "inbound" ? "Email reply" : "Email sent";
  if (activity.kind === "meeting") return activity.title || "Meeting";
  if (activity.kind === "note") return "Note";
  if (activity.kind === "task") return "Task";
  return "Activity";
}

function fmtDuration(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

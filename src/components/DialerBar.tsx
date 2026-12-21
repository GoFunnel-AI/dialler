import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Clock,
  Lock,
  Pause,
  Phone,
  PhoneOff,
  Play,
  Settings as SettingsIcon,
  SkipForward,
  Voicemail,
  X,
} from "lucide-react";
import { useDismiss } from "./ui";
import { useCrm } from "../state/CrmContext";
import { useActiveSession } from "../hooks/useActiveSession";
import {
  addOverride,
  advance,
  back,
  completeWrap,
  endSession,
  isCallLive,
  isInSession,
  retryCall,
  setAutoSmsNotice,
  setCountdownSec,
  setPaused,
  setPhase,
  setSkipReason,
  type ActiveSession,
  type LiveCall,
} from "../lib/powerDialerStore";
import {
  callLabel,
  canMark,
  markCall,
  placeCall,
  skipLead,
  useDialerFrame,
  type DialerFrameState,
} from "../lib/clickToCall";
import { setCallActive } from "../lib/notificationSounds";
import { localTimeString, tzForPhone, withinCallWindow } from "../lib/leadTz";
import { callCadence } from "../lib/callCadence";
import {
  PRE_CALL_DISPOSITIONS,
  preCallPillClass,
  type PreCallDisposition,
} from "../lib/dispositions";
import { useVoicemailDrop } from "../lib/voicemailDrops";
import {
  resolveCallerIdForLead,
  setCallerIdOverride,
  useCallerIdSettings,
  type CallerIdNumber,
  type PhoneCountry,
} from "../lib/callerIdPools";

const COUNTDOWN_MS = 3000;
const SKIP_MS = 1500;

/**
 * DialerBar — pinned top of the lead page during an active session.
 *
 * Shows the list name + position, the live call state + timer, a Picked Up
 * button, the disposition buttons, a quick note field and Pause / Back /
 * Skip / End controls. Drives the session state in `powerDialerStore`.
 *
 * Each lead that passes the auto-skip rules gets a REAL call through the
 * GoFunnel dialer frame (`placeCall`); the call state shown here comes only
 * from what the frame says (ringing → connected → call_ended). The setter's
 * Pickup / No Pickup is logged in the CRM once the call has ended.
 *
 * Only renders when the current lead is the session's current lead —
 * navigating away from the session temporarily hides the bar, and the
 * sidebar Power Dialer link brings the user back.
 */
export function DialerBar({ leadIdInView }: { leadIdInView: string }) {
  const session = useActiveSession();
  const frame = useDialerFrame();
  const navigate = useNavigate();
  const {
    state,
    touchDial,
    setOnCall,
    canClaimNow,
    applyPreCallDisposition,
  } = useCrm();
  const call = session?.call ?? null;
  const live = isCallLive(call);
  // The setter stays on this lead while the call is live, and after it ends
  // until Pickup / No Pickup is marked.
  const mustStay = live || (session?.phase === "ringing" && !!call && canMark(call) && (call.untracked || call.status === "ended"));

  const me = state.session.signedInAs ?? "Raff Talbot";
  const currentLeadId = session?.leadIds[session.index];
  const isCurrent = session && currentLeadId === leadIdInView;

  // Voicemail Drop state for the current ringing lead. The button in the
  // ringing row opens one of three compact banners:
  //   "missing"  → rep has NOT saved a drop → nudge them into Settings
  //   "confirm"  → ask before dropping the recording into the call
  //   "dropped"  → briefly show "Voicemail dropped" while countdown advances
  // Resets back to "closed" whenever the ringing phase leaves or the current
  // lead changes so the next call starts with no banner.
  const myVoicemailDrop = useVoicemailDrop(me);
  const [vmDropPrompt, setVmDropPrompt] = useState<"closed" | "missing" | "confirm" | "dropped">("closed");
  // Reset the banner when the session or current lead changes — but NOT on
  // phase change, so the "Voicemail dropped" success flash stays visible
  // through the 3-second countdown and the setter can see what happened.
  useEffect(() => {
    setVmDropPrompt("closed");
  }, [session?.id, session?.index]);

  // Hide the bar if the viewer is on a different lead than the session points to —
  // they can still hit the sidebar Power Dialer link to jump back.
  // Hooks below run unconditionally; we just no-op where no session is active.
  const lead = session ? state.leads.find((l) => l.id === currentLeadId) : undefined;
  const contact = useMemo(
    () => (lead ? state.contacts.find((c) => c.leadId === lead.id) : undefined),
    [lead, state.contacts],
  );
  const tz = useMemo(() => tzForPhone(contact?.phone), [contact?.phone]);
  const [nowTs, setNowTs] = useState(() => Date.now());
  const localTime = useMemo(() => localTimeString(tz, new Date(nowTs)), [tz, nowTs]);
  const inWindow = useMemo(() => withinCallWindow(tz, new Date(nowTs)), [tz, nowTs]);
  const cooldownUntil = lead ? state.session.cooldowns[lead.id] : undefined;
  const cooldownLeft = cooldownUntil
    ? Math.max(0, Math.ceil((new Date(cooldownUntil).getTime() - nowTs) / 1000))
    : 0;

  // Tick every 500ms for the live timers / local-time display / countdown.
  useEffect(() => {
    if (!session || session.phase === "complete") return;
    const t = window.setInterval(() => setNowTs(Date.now()), 500);
    return () => window.clearInterval(t);
  }, [session?.id, session?.phase]);

  // Keep the chime-mute + idle-pause active while a real call is live.
  useEffect(() => {
    setCallActive(live);
    setOnCall(live);
    return () => {
      setCallActive(false);
      setOnCall(false);
    };
  }, [live, setOnCall]);

  // Refresh the dial stamp on each tick while on a call, matching the old
  // Power Dialer page's defence-in-depth against idle logout.
  useEffect(() => {
    if (!session || !live) return;
    touchDial();
    const t = window.setInterval(() => touchDial(), 60_000);
    return () => window.clearInterval(t);
  }, [live, session?.id, touchDial]);

  // When the session's current lead changes, navigate the URL to it and run
  // the auto-skip rules (DNC / out-of-hours / cooldown / exclusive lock).
  useEffect(() => {
    if (!session) return;
    if (session.phase === "complete") return;
    const targetId = session.leadIds[session.index];
    if (!targetId) return;
    if (targetId !== leadIdInView) {
      // The URL is pointed at a different lead — nudge it to the session lead.
      navigate(`/leads/${targetId}?list=${session.listKey}&session=${session.id}`, { replace: true });
      return;
    }
    // Only evaluate auto-skip rules when the phase enters 'ringing' on this
    // lead, before its call is placed, and we haven't overridden it.
    if (session.phase !== "ringing") return;
    if (session.call) return;
    const targetLead = state.leads.find((l) => l.id === targetId);
    if (!targetLead) return;
    // Do Not Call is a hard block: no "Dial anyway" can place a real call to
    // it (skipLead marks it refused, which hides that button).
    if (targetLead.dnc) {
      skipLead("Do Not Call");
      return;
    }
    // Cooldown is hard too, even for a lead overridden earlier: the CRM refuses
    // to log a dial to a lead on cooldown, so a real call would go unrecorded.
    if (cooldownLeft > 0) {
      setPhase("cooldown");
      setSkipReason(`Whisperflow cooldown · ${cooldownLeft}s left`);
      if (!session.paused) window.setTimeout(advance, SKIP_MS);
      return;
    }
    // "Dial anyway" skips the CRM's own soft rules below (calling window,
    // exclusive lock, cadence), as it did before calls were real.
    // The dialer still enforces its own Do Not Call list and calling hours
    // (a 409 about the number skips the lead).
    if (session.overrides.includes(targetId)) {
      dialNow(targetLead);
      return;
    }
    if (!inWindow) {
      setPhase("skipped");
      setSkipReason(`Outside calling window (local ${localTime})`);
      if (!session.paused) window.setTimeout(advance, SKIP_MS);
      return;
    }
    if (!canClaimNow(targetId)) {
      const firstDial = !!targetLead.firstDialBy;
      const lockedTo = targetLead.firstDialBy ?? targetLead.nurtureClaimedBy ?? "another setter";
      const window_ = firstDial ? "30 min" : "24 hr";
      setPhase("skipped");
      setSkipReason(`Locked to ${lockedTo} · exclusive for ${window_}`);
      if (!session.paused) window.setTimeout(advance, SKIP_MS);
      return;
    }
    // Cadence rules Raff spelled out on 17 Dec: single dial first, 30-min
    // gap before the second, 3-per-day cap. Honour them unless the setter
    // explicitly overrides (Dial Anyway).
    const cadence = callCadence(targetId, state.activities);
    if (!cadence.allowed) {
      setPhase("skipped");
      setSkipReason(cadence.reason ?? "Cadence block");
      if (!session.paused) window.setTimeout(advance, SKIP_MS);
      return;
    }
    dialNow(targetLead);

    // Every rule passed (or the setter pressed Dial anyway): place the real
    // call, unless the session is paused (Resume places it).
    function dialNow(target: { id: string; name: string }) {
      if (!session || session.paused) return;
      if (!contact?.phone) {
        skipLead("No phone on file");
        return;
      }
      void placeCall({ leadId: target.id, phone: contact.phone, name: target.name, email: contact.email });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // leadIdInView: after advance() the first run only moves the URL to the
    // next lead; the rules (and the call) run once the page is on it.
  }, [session?.index, session?.phase, session?.id, session?.paused, session?.call, leadIdInView, inWindow, cooldownLeft]);

  // Countdown → advance. Waits for a live call to end (a disposition can be
  // picked while still talking).
  useEffect(() => {
    if (!session || session.phase !== "countdown" || session.paused || live) return;
    setCountdownSec(COUNTDOWN_MS / 1000);
    const start = Date.now();
    const i = window.setInterval(() => {
      const left = Math.max(0, (COUNTDOWN_MS - (Date.now() - start)) / 1000);
      setCountdownSec(Number(left.toFixed(1)));
    }, 100);
    const t = window.setTimeout(() => advance(), COUNTDOWN_MS);
    return () => {
      window.clearInterval(i);
      window.clearTimeout(t);
    };
  }, [session?.phase, session?.paused, session?.id, live]);

  // Keyboard shortcuts while a session is live and the viewer is on its lead.
  // Raff (17 Dec Push 7 walkthrough): "1" jumps to the next lead when the
  // nav lock is clear, "2" through "9" fire the matching Pre-Call
  // Disposition after Pickup (wrap phase), space pauses, arrows navigate,
  // escape ends. (Direct Booking's old "8" shortcut was dropped Dec 2026;
  // Triage Completed is now 8 and Outbound Booked is now 9.)
  useEffect(() => {
    if (!isCurrent || !session) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && (target.tagName === "TEXTAREA" || target.tagName === "INPUT")) return;
      // Pre-Call Disposition hotkeys (only after Pickup, when nav is unlocked).
      if (session.phase === "wrap") {
        const disp = PRE_CALL_DISPOSITIONS.find((d) => d.shortcut === event.key);
        if (disp) {
          event.preventDefault();
          onPreCallDisposition(disp);
          return;
        }
      }
      // "1" = Next Lead. Only when nav isn't locked to this lead — a live
      // call (and, after it, a missing Pickup / No Pickup) holds the lock.
      if (event.key === "1") {
        if (mustStay) return;
        event.preventDefault();
        advance();
        return;
      }
      if (event.key === " ") {
        event.preventDefault();
        setPaused(!session.paused);
      } else if (event.key === "ArrowRight" || event.key === "s") {
        if (mustStay) return;
        event.preventDefault();
        advance();
      } else if (event.key === "ArrowLeft" || event.key === "b") {
        if (mustStay) return;
        event.preventDefault();
        back();
      } else if (event.key === "Escape") {
        event.preventDefault();
        onEnd();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCurrent, session?.phase, session?.paused, session?.id, mustStay, live]);

  // Don't render if no session or not on the session's current lead.
  if (!session || !lead || !isCurrent) return null;

  const total = session.leadIds.length;
  // The timer runs from the moment the dialer said the call started (or connected).
  const timerFrom = call?.connectedAtMs ?? call?.startedAtMs ?? null;
  const callSeconds = timerFrom ? Math.floor(((call?.endedAtMs ?? nowTs) - timerFrom) / 1000) : 0;

  // Pickup / No Pickup / Voicemail Drop mark the call; it is logged in the
  // CRM when the call ends (ClickToCallPanel), with the dialer's real duration.
  function onPickedUp() {
    markCall("answered");
    touchDial();
  }

  function onNoAnswer() {
    markCall("attempted");
    touchDial();
  }

  function onPreCallDisposition(disp: PreCallDisposition) {
    if (!lead || !session) return;
    // Tag the lead with the disposition; the next lead comes up once the
    // call has ended and been logged.
    applyPreCallDisposition(lead.id, disp.id);
    completeWrap({ isSet: !!disp.isSet });
    touchDial();
  }

  function onVoicemailDropClick() {
    if (!lead) return;
    if (!myVoicemailDrop) {
      setVmDropPrompt("missing");
      return;
    }
    setVmDropPrompt("confirm");
  }

  function onConfirmVoicemailDrop() {
    if (!lead || !myVoicemailDrop) return;
    // Best-effort playback so the drop *feels* like it plays into the call.
    // Autoplay can be blocked by the browser; the flow still logs cleanly.
    try {
      const audio = new Audio(myVoicemailDrop.dataUrl);
      audio.volume = 0.55;
      void audio.play().catch(() => {});
    } catch {
      /* ignore */
    }
    // Logged as No Pickup (Voicemail Drop) when the call ends, with the
    // first-dial auto SMS on brand-new leads, same as No Pickup.
    markCall("voicemail");
    setVmDropPrompt("dropped");
    touchDial();
  }

  function onEnd() {
    if (live) {
      const ok = window.confirm("A call is still live in the dialer. End the session anyway? This drops the call and it isn't logged in the CRM.");
      if (!ok) return;
    } else if (call && canMark(call)) {
      const ok = window.confirm("This call isn't logged yet. End the session anyway? Press Cancel, then Pickup or No Pickup, to log it.");
      if (!ok) return;
    }
    // Ending the session closes the dialer frame (ClickToCallPanel).
    const key = session?.listKey ?? "";
    endSession();
    // "single:..." sessions are started from the lead page's Dial button —
    // ending them should leave the setter on the same lead, not kick back to
    // a list view.
    if (key.startsWith("single:")) {
      // no navigation
    } else if (key.startsWith("view:")) {
      navigate(`/views/${encodeURIComponent(key.slice(5))}`, { replace: true });
    } else if (key === "inbox") {
      navigate("/inbox", { replace: true });
    } else {
      navigate("/leads", { replace: true });
    }
  }

  // While a call exists on this lead the chip shows what the dialer says.
  const showCallState = !!call && (live || session.phase === "ringing");
  const stateText = showCallState && call ? callLabel(call, frame) : phaseLabel(session, inWindow, localTime);
  const stateTone = showCallState && call ? callTone(call) : phaseTone(session.phase);

  return (
    <div className="sticky top-0 z-30 border-b border-white/10 bg-[rgba(16,18,24,0.92)] px-4 py-2.5 backdrop-blur-md shadow-[0_2px_10px_-4px_rgba(0,0,0,0.5)]">
      {/* Row 1: left meta + centre state + right controls */}
      <div className="flex items-center gap-3">
        <SessionChip title={session.listTitle} position={`${session.index + 1} of ${total}`} />
        {/* 17 Dec Push 8: auto-matched outbound Caller ID pill — picks the
            primary active +44 (UK) or +1 (US) number based on the lead's
            phone country prefix. Reps can pop the dropdown and pin a
            manual override per call. */}
        <CallerIdPill leadId={lead.id} leadPhone={contact?.phone} />
        {/* 17 Dec Push 7: hide the state pill entirely during the wrap phase
            (post-Pickup disposition selection) — the Pre-Call Disposition
            buttons in row 2 already communicate what the setter needs to do. */}
        {(session.phase !== "wrap" || live) && (
          <StateChip
            tone={stateTone}
            label={stateText}
            timer={fmtDuration(callSeconds)}
            showTimer={showCallState && !!timerFrom && (live || call?.status === "ended")}
            pulse={call?.status === "ringing" || call?.status === "placing" || call?.status === "opening" || call?.status === "dialing"}
          />
        )}
        {lead.firstDialUntil && Date.now() < +new Date(lead.firstDialUntil) && (
          <LockChip label={`${lead.firstDialBy ?? "Setter"} · ${fmtCountdown(+new Date(lead.firstDialUntil) - Date.now())} left`} tone="amber" />
        )}
        {lead.nurtureClaimedUntil && Date.now() < +new Date(lead.nurtureClaimedUntil) && (
          <LockChip label={`${lead.nurtureClaimedBy ?? "Setter"} · ${fmtCountdown(+new Date(lead.nurtureClaimedUntil) - Date.now())} left`} tone="emerald" />
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <SessionButton
            onClick={() => setPaused(!session.paused)}
            title={session.paused ? "Resume (Space)" : "Pause (Space)"}
          >
            {session.paused ? <Play size={13} /> : <Pause size={13} />}
            {session.paused ? "Resume" : "Pause"}
          </SessionButton>
          <SessionButton
            onClick={back}
            disabled={session.index === 0 || mustStay}
            title={mustStay ? stayReason(call) : "Previous lead (←)"}
          >
            <ArrowLeft size={13} />
            Back
          </SessionButton>
          <SessionButton
            onClick={advance}
            disabled={mustStay}
            title={mustStay ? stayReason(call) : "Skip to next (→)"}
          >
            Skip
            <SkipForward size={13} />
          </SessionButton>
          <SessionButton onClick={onEnd} title="End session (Esc)" variant="danger">
            <X size={13} />
            End
          </SessionButton>
        </div>
      </div>

      {/* Row 2: actions for the current phase. */}
      <div className="mt-2">
        {session.phase === "ringing" || session.phase === "connected" ? (
          <CallRow
            call={call}
            frame={frame}
            paused={session.paused}
            onPickedUp={onPickedUp}
            onNoPickup={onNoAnswer}
            onVoicemailDrop={onVoicemailDropClick}
            onRetry={retryCall}
          />
        ) : session.phase === "wrap" ? (
          <WrapRow
            onNextLead={advance}
            nextLeadDisabled={live}
            onPick={onPreCallDisposition}
          />
        ) : session.phase === "countdown" ? (
          <CountdownRow seconds={session.countdownSec} onAdvanceNow={advance} paused={session.paused} waitingForCall={live} />
        ) : session.phase === "skipped" || session.phase === "cooldown" ? (
          <SkipRow
            reason={session.skipReason ?? "Skipping"}
            onSkipNow={advance}
            // Not offered for the dialer's own refusals (Do Not Call, a block, no
            // phone), nor for a cooldown: the CRM refuses to log a dial to a lead
            // on cooldown, so a real call placed through it would go unrecorded.
            onDialAnyway={call?.status === "refused" || session.phase === "cooldown" ? undefined : () => {
              if (!lead) return;
              addOverride(lead.id);
            }}
          />
        ) : session.phase === "complete" ? (
          <CompleteRow onEnd={onEnd} />
        ) : null}
      </div>

      {(session.phase === "ringing" || session.phase === "connected" || session.phase === "countdown") && vmDropPrompt !== "closed" && (
        <VoicemailDropPrompt
          state={vmDropPrompt}
          dropLength={myVoicemailDrop?.durationSec}
          onConfirm={onConfirmVoicemailDrop}
          onDismiss={() => setVmDropPrompt("closed")}
        />
      )}

      {session.autoSmsNotice && (
        <div className="mt-2 flex items-start gap-2 rounded-xl border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-[12px] text-sky-100">
          <Check size={13} className="mt-0.5 text-sky-300" />
          <span className="flex-1">
            <span className="mr-2 text-[10px] font-semibold uppercase tracking-wider text-sky-300">Auto SMS sent</span>
            {session.autoSmsNotice}
          </span>
          <button
            type="button"
            onClick={() => setAutoSmsNotice(null)}
            className="shrink-0 text-sky-300/70 hover:text-white"
            aria-label="Dismiss"
          >
            <X size={13} />
          </button>
        </div>
      )}
    </div>
  );
}

function stayReason(call: LiveCall | null): string {
  return isCallLive(call) ? "Hang up in the dialer first" : "Mark Pickup Or No Pickup";
}

// Guard to re-export so LeadPage can decide whether to render the bar.
export { isInSession as leadIsInActiveSession };

function SessionChip({ title, position }: { title: string; position: string }) {
  return (
    <div className="flex min-w-0 shrink items-baseline gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[12px]">
      <span className="truncate font-semibold text-white">{title}</span>
      <span className="text-[11px] tabular-nums text-slate-400">· {position}</span>
    </div>
  );
}

/** Compact flag + number pill that surfaces the outbound Caller ID the
 *  dialer will use for the current lead. Click opens a popover with an
 *  "Auto-match" reset + the active UK (+44) and US (+1) numbers so the rep
 *  can pin a manual override per call. */
function CallerIdPill({ leadId, leadPhone }: { leadId: string; leadPhone: string | undefined }) {
  const settings = useCallerIdSettings();
  const resolved = useMemo(
    () => resolveCallerIdForLead(settings, leadId, leadPhone),
    [settings, leadId, leadPhone],
  );
  const [open, setOpen] = useState(false);
  const closeMenu = () => setOpen(false);
  const autoCountry = resolved.autoCountry;
  const number = resolved.number;
  const flag = number?.country === "UK" ? "🇬🇧" : "🇺🇸";
  const trailingLabel = resolved.isManual
    ? "Manual"
    : settings.autoMatch
      ? "Auto Change Number"
      : "Default";
  const toneClass = resolved.isManual
    ? "border-amber-400/40 bg-amber-500/10 text-amber-100 hover:bg-amber-500/20"
    : "border-sky-400/30 bg-sky-500/10 text-sky-100 hover:bg-sky-500/20";
  const labelToneClass = resolved.isManual ? "text-amber-200/90" : "text-sky-200/90";
  const ukPool = settings.numbers.filter((n) => n.country === "UK" && n.active);
  const usPool = settings.numbers.filter((n) => n.country === "US" && n.active);
  return (
    <div className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title={number ? `Dialling from ${number.display} · ${number.label}` : "No Caller ID configured"}
        aria-label="Outbound Caller ID"
        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium ${toneClass}`}
      >
        <span className="text-[12px] leading-none">{flag}</span>
        <span className="tabular-nums">{number?.display ?? "No Caller ID"}</span>
        <span className={`text-[9px] font-semibold uppercase tracking-[0.1em] ${labelToneClass}`}>
          {trailingLabel}
        </span>
        <ChevronDown size={11} className="opacity-80" />
      </button>
      {open && (
        <CallerIdDropdown
          leadId={leadId}
          selectedId={number?.id}
          isManual={resolved.isManual}
          autoCountry={autoCountry}
          autoMatch={settings.autoMatch}
          ukPool={ukPool}
          usPool={usPool}
          onClose={closeMenu}
        />
      )}
    </div>
  );
}

function CallerIdDropdown({
  leadId,
  selectedId,
  isManual,
  autoCountry,
  autoMatch,
  ukPool,
  usPool,
  onClose,
}: {
  leadId: string;
  selectedId: string | undefined;
  isManual: boolean;
  autoCountry: PhoneCountry;
  autoMatch: boolean;
  ukPool: CallerIdNumber[];
  usPool: CallerIdNumber[];
  onClose: () => void;
}) {
  // Click-outside + Escape dismisses the popover without leaking a global
  // listener.
  const ref = useDismiss(true, onClose);
  return (
    <div
      ref={ref}
      className="glass-menu absolute left-0 top-full z-40 mt-1 min-w-[280px] rounded-2xl p-1.5"
    >
      <button
        type="button"
        onClick={() => {
          setCallerIdOverride(leadId, null);
          onClose();
        }}
        className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] ${
          !isManual ? "bg-sky-500/15 text-sky-100" : "text-slate-200 hover:bg-white/5"
        }`}
      >
        <span className="text-[13px] leading-none">{autoCountry === "UK" ? "🇬🇧" : "🇺🇸"}</span>
        <span className="flex-1">
          Auto-match by lead country
          <span className="ml-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-sky-300/80">
            {autoMatch ? `Auto ${autoCountry}` : "Default"}
          </span>
        </span>
        {!isManual && <Check size={12} className="text-sky-300" />}
      </button>
      {ukPool.length > 0 && (
        <>
          <div className="mt-1.5 px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
            UK · +44
          </div>
          {ukPool.map((n) => (
            <CallerIdDropdownRow
              key={n.id}
              number={n}
              selected={isManual && selectedId === n.id}
              onPick={() => {
                setCallerIdOverride(leadId, n.id);
                onClose();
              }}
            />
          ))}
        </>
      )}
      {usPool.length > 0 && (
        <>
          <div className="mt-1.5 px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
            US · +1
          </div>
          {usPool.map((n) => (
            <CallerIdDropdownRow
              key={n.id}
              number={n}
              selected={isManual && selectedId === n.id}
              onPick={() => {
                setCallerIdOverride(leadId, n.id);
                onClose();
              }}
            />
          ))}
        </>
      )}
    </div>
  );
}

function CallerIdDropdownRow({
  number,
  selected,
  onPick,
}: {
  number: CallerIdNumber;
  selected: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onPick}
      className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] ${
        selected ? "bg-amber-500/15 text-amber-100" : "text-slate-200 hover:bg-white/5"
      }`}
    >
      <span className="text-[13px] leading-none">{number.country === "UK" ? "🇬🇧" : "🇺🇸"}</span>
      <span className="flex-1 truncate">
        <span className="tabular-nums">{number.display}</span>
        <span className="ml-2 text-[11px] text-slate-400">{number.label}</span>
        {number.primary && (
          <span className="ml-1.5 text-[9px] font-semibold uppercase tracking-[0.1em] text-emerald-300/90">
            Primary
          </span>
        )}
      </span>
      {selected && <Check size={12} className="text-amber-300" />}
    </button>
  );
}

function StateChip({
  tone,
  label,
  timer,
  showTimer,
  pulse,
}: {
  tone: "sky" | "emerald" | "amber" | "slate" | "rose";
  label: string;
  timer: string;
  showTimer: boolean;
  pulse: boolean;
}) {
  const palette: Record<typeof tone, { bg: string; dot: string; text: string }> = {
    sky: { bg: "bg-sky-500/15", dot: "bg-sky-300", text: "text-sky-100" },
    emerald: { bg: "bg-emerald-500/15", dot: "bg-emerald-300", text: "text-emerald-100" },
    amber: { bg: "bg-amber-500/15", dot: "bg-amber-300", text: "text-amber-100" },
    rose: { bg: "bg-rose-500/15", dot: "bg-rose-300", text: "text-rose-100" },
    slate: { bg: "bg-white/[0.05]", dot: "bg-white/50", text: "text-slate-200" },
  };
  const p = palette[tone];
  return (
    <div className={`inline-flex items-center gap-2 rounded-full px-3 py-1 text-[12px] ${p.bg} ${p.text}`} data-testid="call-state">
      <span className={`h-1.5 w-1.5 rounded-full ${p.dot} ${pulse ? "animate-pulse" : ""}`} />
      <span className="font-medium">{label}</span>
      {showTimer && (
        <span className="inline-flex items-center gap-1 tabular-nums text-[11px] text-white/70">
          <Clock size={11} /> {timer}
        </span>
      )}
    </div>
  );
}

function LockChip({ label, tone }: { label: string; tone: "amber" | "emerald" }) {
  const palette = tone === "amber"
    ? "border-amber-300/50 bg-amber-500/10 text-amber-100"
    : "border-emerald-300/50 bg-emerald-500/10 text-emerald-100";
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] ${palette}`}>
      <Lock size={10} /> {label}
    </span>
  );
}

function SessionButton({
  onClick,
  disabled,
  title,
  children,
  variant = "neutral",
}: {
  onClick: () => void;
  disabled?: boolean;
  title?: string;
  children: ReactNode;
  variant?: "neutral" | "danger";
}) {
  const cls = variant === "danger"
    ? "border-rose-400/40 bg-rose-500/15 text-rose-100 hover:border-rose-400/60 hover:bg-rose-500/25"
    : "border-white/15 bg-white/[0.04] text-slate-100 hover:border-white/25 hover:bg-white/[0.08]";
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${cls}`}
    >
      {children}
    </button>
  );
}

/**
 * CallRow — row 2 while the current lead's call is being placed or is live.
 * Shows what the dialer is doing, Pickup / No Pickup / Voicemail Drop once
 * there is a call to mark, and Try again after a dialer problem.
 */
function CallRow({
  call,
  frame,
  paused,
  onPickedUp,
  onNoPickup,
  onVoicemailDrop,
  onRetry,
}: {
  call: LiveCall | null;
  frame: DialerFrameState;
  paused: boolean;
  onPickedUp: () => void;
  onNoPickup: () => void;
  onVoicemailDrop: () => void;
  onRetry: () => void;
}) {
  if (!call) {
    return (
      <div className="flex items-center gap-2 text-[12px] text-slate-200">
        {paused ? "Paused · press Resume to call this lead" : "Connecting dialer…"}
      </div>
    );
  }
  if (call.status === "error" || call.status === "failed") {
    const text = call.status === "failed"
      ? `Call didn't go through · ${call.failReason ?? "the dialer couldn't place it"}`
      : call.error?.message ?? "The dialer had a problem.";
    return (
      <div className="flex flex-wrap items-center gap-2 text-[12px] text-rose-100" role="alert">
        <span className="min-w-0">{text}</span>
        <button
          type="button"
          onClick={onRetry}
          className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[11.5px] font-medium text-slate-100 hover:border-white/25"
        >
          Try again
        </button>
      </div>
    );
  }
  if (canMark(call)) {
    const hint = call.untracked
      ? "Calling in your open dialer · Hang up there, then Mark Pickup Or No Pickup"
      : call.status === "ended"
        ? "Call ended · Mark Pickup Or No Pickup"
        : "Mark Pickup Or No Pickup";
    return <RingingRow onPickedUp={onPickedUp} onNoPickup={onNoPickup} onVoicemailDrop={onVoicemailDrop} hint={hint} />;
  }
  if (call.mark && !call.logged) {
    return (
      <div className="flex items-center gap-2 text-[12px] text-slate-200">
        {call.mark === "voicemail" ? "Voicemail Drop marked" : "No Pickup marked"} · hang up in the dialer to log it and move on
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-[12px] text-slate-200">
      {frame.signedIn === false
        ? "Sign in to the dialer on the left to place the call"
        : "Connecting dialer…"}
    </div>
  );
}

function RingingRow({
  onPickedUp,
  onNoPickup,
  onVoicemailDrop,
  hint,
}: {
  onPickedUp: () => void;
  onNoPickup: () => void;
  onVoicemailDrop: () => void;
  hint: string;
}) {
  // 17 Dec Push 7: during the ringing / pre-answer phase we expose ONLY the
  // three live-call actions. Disposition buttons (including Nurture /
  // Callback / WhatsApp and Bad Fit) are hidden until the setter marks
  // Pickup — they're the Pre-Call Disposition set that appears in WrapRow.
  // "1 Next Lead" isn't shown here either because navigation is locked
  // until Pickup / No Pickup / Voicemail Drop is logged.
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onPickedUp}
        className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/80 px-3.5 py-1.5 text-[12px] font-semibold text-emerald-50 shadow-[0_6px_14px_-6px_rgba(16,185,129,0.65)] hover:bg-emerald-500"
      >
        <Phone size={13} /> Pickup
      </button>
      <button
        type="button"
        onClick={onNoPickup}
        className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/10 px-3.5 py-1.5 text-[12px] font-semibold text-rose-100 hover:bg-rose-500/20"
      >
        <PhoneOff size={13} /> No Pickup
      </button>
      <button
        type="button"
        onClick={onVoicemailDrop}
        className="inline-flex items-center gap-1.5 rounded-full border border-indigo-400/40 bg-indigo-500/10 px-3.5 py-1.5 text-[12px] font-semibold text-indigo-100 hover:bg-indigo-500/20"
        title="Drop your saved voicemail script into the call"
      >
        <Voicemail size={13} /> Voicemail Drop
      </button>
      <span className="ml-auto text-[11px] font-medium text-amber-200">{hint}</span>
    </div>
  );
}

/**
 * Compact banner shown beneath the ringing row when the setter clicks
 * `Voicemail Drop`. Three-state micro-flow:
 *   - "missing"   → rep has no saved drop; link straight to Settings.
 *   - "confirm"   → "Drop Voicemail" / "No Drop" choice (safe default; one
 *                   accidental click won't play a message to the lead).
 *   - "dropped"   → brief "Voicemail dropped" success flash while the
 *                   3-second auto-advance runs its course.
 */
function VoicemailDropPrompt({
  state,
  dropLength,
  onConfirm,
  onDismiss,
}: {
  state: "missing" | "confirm" | "dropped";
  dropLength?: number;
  onConfirm: () => void;
  onDismiss: () => void;
}) {
  if (state === "missing") {
    return (
      <div className="mt-2 flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-100">
        <Voicemail size={13} className="mt-0.5 text-amber-200" />
        <span className="flex-1">
          <span className="mr-2 text-[10px] font-semibold uppercase tracking-wider text-amber-200">No Voicemail Drop Saved</span>
          Go into settings and make one, then you can drop it here on the next ring that goes to voicemail.
        </span>
        <Link
          to="/settings#voicemail-drop"
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-300/60 bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-50 hover:bg-amber-400/25"
          onClick={onDismiss}
        >
          <SettingsIcon size={11} /> Open Settings
        </Link>
        <button
          type="button"
          onClick={onDismiss}
          className="shrink-0 text-amber-200/70 hover:text-white"
          aria-label="Dismiss"
        >
          <X size={13} />
        </button>
      </div>
    );
  }
  if (state === "confirm") {
    return (
      <div className="mt-2 flex items-start gap-2 rounded-xl border border-indigo-400/40 bg-indigo-500/10 px-3 py-2 text-[12px] text-indigo-100">
        <Voicemail size={13} className="mt-0.5 text-indigo-200" />
        <span className="flex-1">
          <span className="mr-2 text-[10px] font-semibold uppercase tracking-wider text-indigo-200">Drop Voicemail?</span>
          Play your saved voicemail script{typeof dropLength === "number" ? ` (${dropLength.toFixed(1)}s)` : ""} into the call and log it as a no-pickup drop.
        </span>
        <button
          type="button"
          onClick={onConfirm}
          className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-500/80 px-3 py-1 text-[11px] font-semibold text-indigo-50 hover:bg-indigo-500"
        >
          <Voicemail size={11} /> Drop Voicemail
        </button>
        <button
          type="button"
          onClick={onDismiss}
          className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-slate-100 hover:border-white/25"
        >
          No Drop
        </button>
      </div>
    );
  }
  return (
    <div className="mt-2 flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-2 text-[12px] text-emerald-100">
      <Check size={13} className="text-emerald-300" />
      <span className="flex-1">
        <span className="mr-2 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">Voicemail Dropped</span>
        Logged as No Pickup (Voicemail Drop) when the call ends, then the next lead comes up.
      </span>
    </div>
  );
}

/**
 * WrapRow — shown after the setter marks Pickup. Lets them tag one of the
 * nine centralized Pre-Call Dispositions (keyboard 2–9, 0) or jump to the
 * next lead with "1 Next Lead". The old Quick note input + legacy
 * disposition buttons were removed on 17 Dec Push 7; Nurture / Callback /
 * WhatsApp is now the first Pre-Call Disposition (shortcut 2), not a
 * separate sibling control.
 */
function WrapRow({
  onNextLead,
  nextLeadDisabled,
  onPick,
}: {
  onNextLead: () => void;
  /** True while the call is still live: the next lead comes up after it ends. */
  nextLeadDisabled: boolean;
  onPick: (disp: PreCallDisposition) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        onClick={onNextLead}
        disabled={nextLeadDisabled}
        className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/40 bg-sky-500/15 px-3 py-1.5 text-[12px] font-semibold text-sky-100 hover:bg-sky-500/25 disabled:cursor-not-allowed disabled:opacity-40"
        title={nextLeadDisabled ? "Hang up in the dialer first" : "Advance to the next lead (1)"}
      >
        <span className="rounded-md bg-sky-400/25 px-1.5 py-[1px] text-[10px] font-bold tabular-nums text-sky-50">1</span>
        Next Lead
      </button>
      <span className="mx-1 h-5 w-px bg-white/10" />
      {PRE_CALL_DISPOSITIONS.map((disp) => (
        <button
          key={disp.id}
          type="button"
          onClick={() => onPick(disp)}
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11.5px] font-medium ${preCallPillClass(disp.tone)}`}
          title={disp.shortcut ? `${disp.label} (${disp.shortcut})` : disp.label}
        >
          {disp.shortcut && (
            <span className="rounded-md bg-white/10 px-1.5 py-[1px] text-[10px] font-bold tabular-nums text-white/90">
              {disp.shortcut}
            </span>
          )}
          {disp.label}
        </button>
      ))}
    </div>
  );
}

// (Legacy `dispositionButtonTone` removed — WrapRow uses `preCallPillClass`
// from `src/lib/dispositions.ts` as the single source of truth.)

function CountdownRow({
  seconds,
  onAdvanceNow,
  paused,
  waitingForCall,
}: {
  seconds: number;
  onAdvanceNow: () => void;
  paused: boolean;
  waitingForCall: boolean;
}) {
  if (waitingForCall) {
    return (
      <div className="flex items-center gap-2 text-[12px] text-slate-200">
        The next lead comes up after the call ends · hang up in the dialer when you're done
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-slate-200">
      <span>
        Next lead in <span className="font-semibold tabular-nums">{seconds.toFixed(1)}s</span>
        {paused && <span className="ml-2 text-amber-300">· Paused</span>}
      </span>
      <button
        type="button"
        onClick={onAdvanceNow}
        className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[11.5px] font-medium text-slate-100 hover:border-white/25"
      >
        Go now <SkipForward size={12} />
      </button>
    </div>
  );
}

function SkipRow({
  reason,
  onSkipNow,
  onDialAnyway,
}: {
  reason: string;
  onSkipNow: () => void;
  /** Left out when the dialer itself refused the number. */
  onDialAnyway?: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-[12px] text-amber-100">
      <span>Skipping · {reason}</span>
      <button
        type="button"
        onClick={onSkipNow}
        className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[11.5px] font-medium text-slate-100 hover:border-white/25"
      >
        Skip now <SkipForward size={12} />
      </button>
      {onDialAnyway && (
        <button
          type="button"
          onClick={onDialAnyway}
          className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[11.5px] font-medium text-slate-100 hover:border-white/25"
        >
          Dial anyway
        </button>
      )}
    </div>
  );
}

function CompleteRow({ onEnd }: { onEnd: () => void }) {
  return (
    <div className="flex items-center gap-2 text-[12px] text-emerald-100">
      <Check size={13} className="text-emerald-300" />
      <span>Session complete.</span>
      <button
        type="button"
        onClick={onEnd}
        className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/[0.04] px-3 py-1.5 text-[11.5px] font-medium text-slate-100 hover:border-white/25"
      >
        Back to list
      </button>
    </div>
  );
}

function phaseLabel(session: ActiveSession, inWindow: boolean, localTime: string): string {
  const { phase, paused } = session;
  // Before the call is placed; once it is, the chip shows the dialer's own state (callLabel).
  if (phase === "ringing") return paused ? "Paused" : "Connecting dialer…";
  if (phase === "connected") return "Connected";
  // The wrap pill itself is hidden during the post-Pickup disposition phase
  // (see row 1), so this label is a defensive fallback only.
  if (phase === "wrap") return "Picked Up";
  if (phase === "countdown") return "Advancing";
  if (phase === "skipped") return session.skipReason ?? "Skipping";
  if (phase === "cooldown") return session.skipReason ?? "Cooldown";
  if (phase === "complete") return "Complete";
  return inWindow ? "Ready" : `Outside window · ${localTime}`;
}

function callTone(call: LiveCall): "sky" | "emerald" | "amber" | "slate" | "rose" {
  switch (call.status) {
    case "ringing":
    case "dialing":
      return "sky";
    case "connected":
      return "emerald";
    case "on_hold":
    case "refused":
      return "amber";
    case "failed":
    case "error":
      return "rose";
    default:
      return "slate";
  }
}

function phaseTone(phase: ActiveSession["phase"]): "sky" | "emerald" | "amber" | "slate" | "rose" {
  if (phase === "ringing") return "sky";
  if (phase === "connected") return "emerald";
  if (phase === "wrap") return "emerald";
  if (phase === "countdown") return "slate";
  if (phase === "skipped" || phase === "cooldown") return "amber";
  if (phase === "complete") return "emerald";
  return "slate";
}

function fmtDuration(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function fmtCountdown(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000));
  if (total >= 3600) {
    // 24-hr nurture window: 'Xh Ym' is readable, m:ss would be '1440:00'.
    const h = Math.floor(total / 3600);
    const m = Math.round((total - h * 3600) / 60);
    return `${h}h ${m}m`;
  }
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

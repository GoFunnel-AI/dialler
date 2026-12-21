import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Check, Loader2, LogIn, PhoneCall } from "lucide-react";
import { DialerFrame } from "./DialerFrame";
import { useCrm } from "../state/CrmContext";
import { useActiveSession } from "../hooks/useActiveSession";
import {
  callDurationSec,
  closeDialerFrame,
  mayHaveBeenPlaced,
  onDialerMessage,
  useDialerFrame,
  type DialerFrameState,
} from "../lib/clickToCall";
import {
  getSnapshot,
  isCallLive,
  patchCall,
  setAutoSmsNotice,
  setPhase,
  type ActiveSession,
  type LiveCall,
} from "../lib/powerDialerStore";
import { dialerCallToMerge } from "../lib/dialerCallLog";

/** Until the frame reports its own height (custom looks), the call card gets this much room. */
const FRAME_HEIGHT = 520;
/** Show the frame anyway if it hasn't said anything by then (e.g. a browser that blocks its cookies). */
const REVEAL_FALLBACK_MS = 3000;

/**
 * ClickToCallPanel — the GoFunnel dialer's call card at the top of the lead
 * page's left column, plus the plain-English state of the call around it.
 *
 * The frame stays mounted for the whole dial session (and into the next one
 * started from this page), so back-to-back calls ring in the same frame. It
 * goes when the session ends or the lead page closes. This panel also logs
 * each real call in the CRM once it has ended and the setter has marked
 * Pickup / No Pickup.
 */
export function ClickToCallPanel() {
  const session = useActiveSession();
  const frame = useDialerFrame();
  useCallLogger(session);

  // Leaving the lead page removes the frame; a call still in it is over.
  useEffect(() => () => closeDialerFrame(), []);
  // So does ending the session: an open frame keeps the CRM from signing an
  // idle person out, so it only stays while someone is dialing.
  const sessionOn = !!session;
  useEffect(() => {
    if (!sessionOn) closeDialerFrame();
  }, [sessionOn]);

  // Keep the frame hidden until it first speaks, so it doesn't open at one
  // size and jump to another.
  const [fallbackFor, setFallbackFor] = useState<string | null>(null);
  useEffect(() => {
    if (!frame.embedUrl || frame.heard) return;
    const url = frame.embedUrl;
    const t = window.setTimeout(() => setFallbackFor(url), REVEAL_FALLBACK_MS);
    return () => window.clearTimeout(t);
  }, [frame.embedUrl, frame.heard]);
  const revealed = !!frame.embedUrl && (frame.heard || fallbackFor === frame.embedUrl);

  const call = session?.call ?? null;
  const visible = !!session && (!!call || !!frame.embedUrl);

  return (
    <div
      className={visible ? "px-3 pt-3" : "h-0 overflow-hidden"}
      aria-hidden={visible ? undefined : true}
      data-testid="click-to-call"
    >
      <section className="rounded-lg border border-white/10 bg-[#1c1c1e]">
        <div className="flex items-center justify-between px-3 py-2">
          <div className="flex items-center gap-2 text-[11px] font-semibold tracking-wider text-slate-500">
            <PhoneCall size={12} className="text-slate-400" />
            DIALER
          </div>
          {call?.test && (
            <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-200">
              Test mode · no phone rings
            </span>
          )}
        </div>
        {call && <CallNotice call={call} frame={frame} frameShown={revealed} />}
        {frame.embedUrl && (
          <div
            className="overflow-hidden rounded-b-lg"
            style={revealed ? undefined : { height: 0 }}
          >
            <DialerFrame
              embedUrl={frame.embedUrl}
              onMessage={onDialerMessage}
              height={FRAME_HEIGHT}
              autoHeight
              title="Dialer"
            />
          </div>
        )}
      </section>
    </div>
  );
}

function CallNotice({ call, frame, frameShown }: { call: LiveCall; frame: DialerFrameState; frameShown: boolean }) {
  if (call.status === "error" && call.error) {
    const title =
      call.error.code === "dialer_not_configured"
        ? "Dialer not connected yet"
        : call.error.code === "site_not_listed"
          ? "This website isn't on the dialer's allowed list"
          : call.error.about === "agent"
            ? "The dialer can't call for you right now"
            : "Couldn't place the call";
    if (mayHaveBeenPlaced(call)) {
      return (
        <Notice tone="rose" icon={<AlertTriangle size={13} />} title="We couldn't tell if the call went out">
          {call.error.message} The call may already be ringing in your dialer: check there before you press
          Try again.
        </Notice>
      );
    }
    return (
      <Notice tone="rose" icon={<AlertTriangle size={13} />} title={title}>
        {call.error.message} Dialing is paused: press Try again in the bar when it's fixed.
      </Notice>
    );
  }
  if (call.status === "failed") {
    return (
      <Notice tone="rose" icon={<AlertTriangle size={13} />} title="The call didn't go through">
        {call.failReason}
      </Notice>
    );
  }
  if (call.status === "refused") {
    return (
      <Notice tone="amber" icon={<AlertTriangle size={13} />} title="Skipped">
        {call.error?.message ?? "This number can't be called."}
      </Notice>
    );
  }
  if (frame.signedIn === false && isCallLive(call)) {
    return (
      <Notice tone="amber" icon={<LogIn size={13} />} title="Sign in to the dialer">
        Sign in below with your dialer password to place the call. You stay signed in on this browser.
      </Notice>
    );
  }
  if (call.status === "opening" && !frame.heard && frameShown) {
    // The frame is on screen but hasn't said anything: it may be showing its
    // own problem (link expired, website not allowed). Let it speak.
    return (
      <Notice tone="slate" icon={<Loader2 size={13} className="animate-spin" />} title="Waiting for the dialer">
        If the dialer below shows a problem, sort it out there, or press End and dial again.
      </Notice>
    );
  }
  if (call.status === "placing" || (call.status === "opening" && !frame.heard)) {
    return (
      <Notice tone="slate" icon={<Loader2 size={13} className="animate-spin" />} title="Connecting dialer…" />
    );
  }
  if (call.untracked && !call.logged) {
    return (
      <Notice tone="sky" icon={<PhoneCall size={13} />} title="Calling in your open dialer">
        Your dialer is already open in another tab or window, so the call rings there. Hang up there, then
        mark Pickup or No Pickup in the bar.
      </Notice>
    );
  }
  if (call.status === "ended") {
    return (
      <Notice tone="slate" icon={<Check size={13} />} title="Call ended">
        {call.outcome ? `Saved in the dialer: ${call.outcome}.` : null}
      </Notice>
    );
  }
  return null;
}

function Notice({
  tone,
  icon,
  title,
  children,
}: {
  tone: "rose" | "amber" | "sky" | "slate";
  icon: ReactNode;
  title: string;
  children?: ReactNode;
}) {
  const palette = {
    rose: "border-rose-400/30 bg-rose-500/10 text-rose-100",
    amber: "border-amber-400/30 bg-amber-500/10 text-amber-100",
    sky: "border-sky-400/30 bg-sky-500/10 text-sky-100",
    slate: "border-white/10 bg-white/[0.04] text-slate-200",
  }[tone];
  return (
    <div className={`mx-3 mb-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-[12px] ${palette}`} role="status">
      <span className="mt-0.5 shrink-0">{icon}</span>
      <span className="min-w-0">
        <span className="block font-semibold">{title}</span>
        {children && <span className="mt-0.5 block text-[11.5px] opacity-90">{children}</span>}
      </span>
    </div>
  );
}

/**
 * Logs each real call in the CRM exactly once: when the call has ended (or
 * rang in a dialer we can't follow) and the setter has marked it. Pickup →
 * answered; No Pickup / Voicemail Drop → attempted. Duration is the time the
 * dialer said the call was connected.
 */
function useCallLogger(session: ActiveSession | null) {
  const { state, logDial, sendFirstDialSms, touchDial, flash } = useCrm();
  const call = session?.call ?? null;
  useEffect(() => {
    if (!session || !call || call.logged || !call.mark) return;
    // "failed" too: the setter marked it before the dialer gave up on it.
    if (!call.untracked && call.status !== "ended" && call.status !== "failed") return;
    patchCall(call.id, { logged: true });

    const lead = state.leads.find((l) => l.id === call.leadId);
    // The dialer's own record of THIS call (its webhook may be here already) isn't a prior dial.
    const thisCall = dialerCallToMerge(state.activities, call.leadId, call.startedAtMs, Date.now());
    const priorOutbound = state.activities.some(
      (a) => a.leadId === call.leadId && a.id !== thisCall?.id && (a.kind === "sms" || (a.kind === "call" && a.direction === "outbound")),
    );
    const result = logDial({
      leadId: call.leadId,
      outcome: call.mark === "answered" ? "answered" : "attempted",
      durationSec: callDurationSec(call),
      mode: session.mode,
      voicemailDrop: call.mark === "voicemail" || undefined,
      clickToCall: { requestId: call.requestId, startedAtMs: call.startedAtMs },
    });
    if (!result.ok) flash(`Call not logged in the CRM: ${result.reason ?? "unknown reason"}`);
    else if (call.mark === "answered") flash("Picked Up logged");

    if (call.mark !== "answered") {
      // 30-min lock on brand-new leads with no prior outbound, plus the first-dial
      // text while texting is switched on. The notice shows only for a text that went out.
      if (!priorOutbound && lead) {
        void sendFirstDialSms(lead.id).then((sent) => {
          const now = getSnapshot();
          if (sent && now && now.leadIds[now.index] === lead.id) setAutoSmsNotice(sent);
        });
      }
      setPhase("countdown");
    }
    touchDial();
    // Runs when the call changes; the CRM state is read as it is right then.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [call]);
}

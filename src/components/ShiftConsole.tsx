/**
 * Power Dialer, during a shift: the GoFunnel dialer's own console in a frame
 * (all real dialing happens in there), with the CRM around it.
 *
 * - Header: the shift status the frame reports, Pause / Resume / End shift
 *   (sent to the frame as host messages), calls and outcomes so far.
 * - Panel: who is on the line now (`call_started` / `call_lead`) and this
 *   shift's saved outcomes (`outcome_saved`). Docked on the left when the page
 *   is wide enough to leave the frame ≥ 1100 px (the dialer's full console);
 *   otherwise a drawer, so the frame keeps the width.
 * - The frame stays mounted for the whole shift: removing it ends the shift.
 *   Leaving the page asks first, and `active` goes to the frame once a minute
 *   while the person works in the CRM.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Pause, Phone, PhoneCall, Play, Power, ListChecks, X, CircleUserRound } from "lucide-react";
import { DialerFrame, type DialerFrameHandle, type DialerMessage } from "./DialerFrame";
import type { ShiftCampaign, ShiftLink } from "../lib/shiftApi";
import { SHIFT_START, shiftEndReason, shiftReducer, type ShiftState, type ShiftStatus } from "../lib/shiftState";
import { useActivePing, useElementSize, useShiftLock } from "../lib/shiftHooks";
import { useNavigationLock } from "../lib/navigationLock";
import type { ShiftSummary } from "./ShiftPicker";

/** The dialer draws its full console in a frame at least this wide. */
const FULL_CONSOLE_MIN = 1100;
const PANEL_WIDTH = 288;
const PANEL_GAP = 12;
/** The body's padding (p-3) and the frame box's border, around the frame. */
const BODY_PAD = 12;
const FRAME_BORDER = 1;
/** After End shift, wait this long for the frame's `shift_ended` before taking it down anyway. */
const END_FALLBACK_MS = 8_000;
/** A Pause / Resume the frame did not answer with a new status stops showing as pending. */
const COMMAND_PENDING_MS = 6_000;
/** The frame never gets shorter than this (a short window scrolls instead). */
const FRAME_MIN_HEIGHT = 360;
/** How long "End the shift first" shows after a refused navigation. */
const BLOCKED_HINT_MS = 5_000;

type Command = "pause" | "resume";

export function ShiftConsole({
  link,
  campaign,
  onEnded,
}: {
  link: ShiftLink;
  campaign: ShiftCampaign;
  onEnded: (summary: ShiftSummary) => void;
}) {
  const frameRef = useRef<DialerFrameHandle>(null);
  const [shift, setShift] = useState<ShiftState>(SHIFT_START);
  const [startedAt] = useState(() => Date.now());
  const [pending, setPending] = useState<Command | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const bodyRef = useRef<HTMLDivElement>(null);
  const size = useElementSize(bodyRef);
  // The frame's own width with the panel docked beside it, from the body's (padded) width.
  const dockedFrameWidth = size.width - 2 * BODY_PAD - PANEL_WIDTH - PANEL_GAP - 2 * FRAME_BORDER;
  const docked = dockedFrameWidth >= FULL_CONSOLE_MIN;
  const frameHeight = size.height - 2 * BODY_PAD - 2 * FRAME_BORDER;

  const onMessage = useCallback((message: DialerMessage) => {
    if (message.type === "shift_status") setPending(null);
    setShift((s) => shiftReducer(s, message, Date.now()));
  }, []);

  // The shift is over (the frame said so, or it never answered End shift).
  const finished = useRef(false);
  const shiftRef = useRef(shift);
  shiftRef.current = shift;
  const finish = useCallback(
    (reason: string | null) => {
      if (finished.current) return;
      finished.current = true;
      const s = shiftRef.current;
      onEnded({ campaignName: campaign.name, calls: s.calls, outcomes: s.log.length, reason: shiftEndReason(reason) });
    },
    [campaign.name, onEnded],
  );
  useEffect(() => {
    if (shift.ended) finish(shift.ended.reason);
  }, [shift.ended, finish]);
  // A Pause / Resume the frame refused (calling hours, …) says nothing back.
  // A pause during a call waits for the save, so it stays pending until then.
  const status = shift.status;
  const inCall = status === "on_call" || status === "wrap_up";
  // Never take the frame down under a live call: wait for it to end first.
  useEffect(() => {
    if (!ending || inCall) return;
    const timer = window.setTimeout(() => finish(null), END_FALLBACK_MS);
    return () => window.clearTimeout(timer);
  }, [ending, inCall, finish]);
  useEffect(() => {
    if (!pending || (pending === "pause" && inCall)) return;
    const timer = window.setTimeout(() => setPending(null), COMMAND_PENDING_MS);
    return () => window.clearTimeout(timer);
  }, [pending, inCall]);

  useActivePing(() => frameRef.current?.post("active"), !ending);
  useShiftLock(true);

  // Somewhere in the CRM refused to leave this page: say why for a moment.
  const { blockedAt } = useNavigationLock();
  const [firstBlockedAt] = useState(blockedAt);
  const [blockedHint, setBlockedHint] = useState(false);
  useEffect(() => {
    if (blockedAt === firstBlockedAt) return;
    setBlockedHint(true);
    const timer = window.setTimeout(() => setBlockedHint(false), BLOCKED_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [blockedAt, firstBlockedAt]);

  // Once the frame is up it stays up whatever the page's size does: its link
  // works once, so a frame taken down cannot come back (and that ends the shift).
  const frameShown = useRef(false);
  if (size.width > 0 && size.height > 0) frameShown.current = true;

  const send = (command: Command) => {
    frameRef.current?.post(command);
    setPending(command);
  };
  const endShift = () => {
    setConfirmEnd(false);
    setEnding(true);
    frameRef.current?.post("end_shift");
  };

  const panel = <ShiftPanel shift={shift} />;

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* Controls sit on the left: the CRM's notification stack is fixed top-right. */}
      <header className="flex flex-wrap items-center gap-2 border-b border-white/5 bg-white/[0.02] px-5 py-3">
        <StatusPill status={status} ending={ending} startedAt={startedAt} />
        <div className="relative flex items-center gap-2">
          <PauseResumeButton status={status} pending={pending} disabled={ending} onSend={send} />
          <button
            type="button"
            onClick={() => setConfirmEnd(true)}
            disabled={ending}
            className="inline-flex items-center gap-1 rounded-full border border-rose-400/40 bg-rose-500/10 px-2.5 py-1 text-[11.5px] font-semibold text-rose-100 hover:border-rose-300/60 disabled:opacity-50"
          >
            {ending ? <Loader2 size={11} className="animate-spin" /> : <Power size={11} />}
            {ending ? "Ending…" : "End shift"}
          </button>
          {!docked && (
            <HeaderButton onClick={() => setDrawerOpen((o) => !o)} pressed={drawerOpen}>
              <ListChecks size={11} /> Shift log
            </HeaderButton>
          )}
          {confirmEnd && (
            <EndShiftConfirm inCall={inCall} onCancel={() => setConfirmEnd(false)} onConfirm={endShift} />
          )}
        </div>
        <span className="mx-1 h-4 w-px bg-white/10" aria-hidden />
        <span className="min-w-0 truncate text-[13px] font-semibold text-white" title={campaign.name}>
          {campaign.name}
        </span>
        <CountPill icon={<PhoneCall size={11} />} value={shift.calls} one="call" many="calls" />
        <CountPill icon={<ListChecks size={11} />} value={shift.log.length} one="outcome" many="outcomes" />
        {!docked && shift.call && (
          <span className="inline-flex min-w-0 items-center gap-1 truncate rounded-full border border-emerald-400/40 bg-emerald-500/10 px-2 py-[2px] text-[11px] font-semibold text-emerald-100">
            <Phone size={11} /> {shift.call.name ?? formatPhone(shift.call.phone)}
          </span>
        )}
      </header>

      {blockedHint && (
        <Banner tone="amber">
          You're on a shift. Leaving the Power Dialer ends it, so press End shift first.
        </Banner>
      )}
      {shift.signedOut && (
        <Banner tone="amber">
          Sign in to the dialer below with your own dialer password. Your shift starts once you're signed in.
        </Banner>
      )}
      {status === "problem" && (
        <Banner tone="rose">
          The dialer stopped dialing in this window (its session ended or failed). End the shift and start a new one.
        </Banner>
      )}

      <div ref={bodyRef} className="relative flex min-h-0 flex-1 gap-3 p-3">
        {docked ? (
          <aside
            key="panel"
            className="thin-scroll flex shrink-0 flex-col gap-3 overflow-auto"
            style={{ width: PANEL_WIDTH }}
          >
            {panel}
          </aside>
        ) : null}
        <div key="frame" className="thin-scroll min-w-0 flex-1 overflow-y-auto overflow-x-hidden rounded-2xl border border-white/10 bg-[#141416]">
          {frameShown.current && (
            <DialerFrame
              ref={frameRef}
              embedUrl={link.embedUrl}
              onMessage={onMessage}
              height={Math.max(frameHeight, FRAME_MIN_HEIGHT)}
              title={`Dialer shift: ${campaign.name}`}
            />
          )}
        </div>
        {!docked && drawerOpen ? (
          <div
            key="drawer"
            className="glass-menu thin-scroll absolute bottom-3 left-3 top-3 flex flex-col gap-3 overflow-auto rounded-2xl p-3"
            style={{ width: PANEL_WIDTH + 24 }}
          >
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-slate-300">Shift log</span>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label="Close shift log"
                className="rounded-full p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X size={13} />
              </button>
            </div>
            {panel}
          </div>
        ) : null}
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------------- */

const STATUS_LOOK: Record<ShiftStatus, { label: string; cls: string; dot: string }> = {
  connecting: { label: "Connecting", cls: "border-sky-400/40 bg-sky-500/10 text-sky-100", dot: "bg-sky-300 animate-pulse" },
  paused: { label: "Paused", cls: "border-amber-400/40 bg-amber-500/10 text-amber-100", dot: "bg-amber-300" },
  ready: { label: "Ready", cls: "border-emerald-400/40 bg-emerald-500/10 text-emerald-100", dot: "bg-emerald-300 animate-pulse" },
  on_call: { label: "On a call", cls: "border-emerald-400/60 bg-emerald-500/20 text-emerald-50", dot: "bg-emerald-300" },
  wrap_up: { label: "Wrap-up", cls: "border-violet-400/40 bg-violet-500/10 text-violet-100", dot: "bg-violet-300" },
  problem: { label: "Not dialing", cls: "border-rose-400/40 bg-rose-500/10 text-rose-100", dot: "bg-rose-300" },
};

function StatusPill({ status, ending, startedAt }: { status: ShiftStatus | null; ending: boolean; startedAt: number }) {
  const look = status
    ? STATUS_LOOK[status]
    : { label: "Opening…", cls: "border-white/10 bg-white/[0.04] text-slate-200", dot: "bg-slate-400 animate-pulse" };
  return (
    <span
      data-testid="shift-status"
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-[2px] text-[11.5px] font-semibold ${look.cls}`}
    >
      <span className={`inline-block h-1.5 w-1.5 rounded-full ${look.dot}`} />
      {ending ? "Ending…" : look.label} · <Elapsed since={startedAt} />
    </span>
  );
}

function PauseResumeButton({
  status,
  pending,
  disabled,
  onSend,
}: {
  status: ShiftStatus | null;
  pending: Command | null;
  disabled: boolean;
  onSend: (command: Command) => void;
}) {
  if (pending) {
    const label = pending === "resume" ? "Resuming…" : status === "on_call" || status === "wrap_up" ? "Pausing after this call" : "Pausing…";
    return (
      <HeaderButton disabled>
        <Loader2 size={11} className="animate-spin" /> {label}
      </HeaderButton>
    );
  }
  if (status === "paused") {
    return (
      <HeaderButton onClick={() => onSend("resume")} disabled={disabled}>
        <Play size={11} /> Resume
      </HeaderButton>
    );
  }
  const canPause = status === "ready" || status === "on_call" || status === "wrap_up";
  const afterCall = status === "on_call" || status === "wrap_up";
  return (
    <HeaderButton onClick={() => onSend("pause")} disabled={disabled || !canPause}>
      <Pause size={11} /> {afterCall ? "Pause after this call" : "Pause"}
    </HeaderButton>
  );
}

function HeaderButton({
  onClick,
  disabled,
  pressed,
  children,
}: {
  onClick?: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={pressed}
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold disabled:opacity-50 ${
        pressed ? "border-white/25 bg-white/[0.10] text-white" : "border-white/10 bg-white/[0.04] text-slate-200 hover:border-white/20"
      }`}
    >
      {children}
    </button>
  );
}

function EndShiftConfirm({ inCall, onCancel, onConfirm }: { inCall: boolean; onCancel: () => void; onConfirm: () => void }) {
  return (
    <div role="dialog" aria-label="End this shift?" className="glass-menu absolute left-0 top-full mt-2 w-[300px] rounded-2xl p-3">
      <div className="text-[13px] font-semibold text-white">End this shift?</div>
      <p className="mt-1 text-[12px] text-slate-300">
        {inCall
          ? "You're on a call. Save its outcome first: ending now closes the dialer screen mid-call."
          : "The dialer stops sending you calls. You can start a new shift any time."}
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[12px] font-semibold text-slate-200 hover:border-white/20"
        >
          Keep dialing
        </button>
        <button
          type="button"
          onClick={onConfirm}
          className="rounded-full bg-rose-500/90 px-3 py-1 text-[12px] font-semibold text-white hover:bg-rose-500"
        >
          End shift
        </button>
      </div>
    </div>
  );
}

function Banner({ tone, children }: { tone: "amber" | "rose"; children: React.ReactNode }) {
  const cls =
    tone === "amber"
      ? "border-amber-400/30 bg-amber-500/[0.08] text-amber-100"
      : "border-rose-400/30 bg-rose-500/[0.08] text-rose-100";
  return (
    <div role="alert" className={`mx-3 mt-3 rounded-xl border px-3 py-2 text-[12.5px] ${cls}`}>
      {children}
    </div>
  );
}

function CountPill({ icon, value, one, many }: { icon: React.ReactNode; value: number; one: string; many: string }) {
  const label = value === 1 ? one : many;
  return (
    <span
      title={`${capitalise(many)} this shift`}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-slate-400/30 bg-slate-500/10 px-2 py-[2px] text-[11px] font-semibold tabular-nums text-slate-200"
    >
      {icon}
      {value} {label}
    </span>
  );
}

/* ---------------------------------------------------------------------- */

function ShiftPanel({ shift }: { shift: ShiftState }) {
  const call = shift.call;
  return (
    <>
      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-3">
        <h2 className="text-[12px] font-semibold text-slate-300">On the line now</h2>
        {call ? (
          <div className="mt-2 flex items-start gap-2.5" data-testid="on-the-line">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-500/10 text-emerald-200">
              <CircleUserRound size={17} />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-semibold text-white">{call.name ?? "Name not known yet"}</div>
              <div className="truncate font-mono text-[11.5px] tabular-nums text-slate-400">{formatPhone(call.phone)}</div>
              {call.email && <div className="truncate text-[11.5px] text-slate-400">{call.email}</div>}
              <div className="mt-1 text-[11px] text-emerald-200">
                On the line · <Elapsed since={call.startedAt} />
              </div>
            </div>
          </div>
        ) : (
          <p className="mt-2 text-[12px] text-slate-500">{idleLine(shift)}</p>
        )}
      </section>

      <section className="flex min-h-0 flex-col rounded-2xl border border-white/10 bg-white/[0.03] p-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[12px] font-semibold text-slate-300">This shift</h2>
          <span className="text-[11px] tabular-nums text-slate-400">
            {shift.calls} {shift.calls === 1 ? "call" : "calls"} · {shift.log.length}{" "}
            {shift.log.length === 1 ? "outcome" : "outcomes"}
          </span>
        </div>
        {shift.log.length === 0 ? (
          <p className="mt-2 text-[12px] text-slate-500">Outcomes you save show up here.</p>
        ) : (
          <ul className="mt-2 space-y-1" data-testid="shift-log">
            {shift.log.map((entry) => (
              <li key={entry.key} className="flex items-center gap-2 rounded-lg px-1.5 py-1.5 hover:bg-white/[0.03]">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-semibold text-white">
                    {entry.name ?? (entry.phone ? formatPhone(entry.phone) : "Unknown caller")}
                  </span>
                  <span className="mt-0.5 inline-flex max-w-full items-center truncate rounded-full border border-sky-400/40 bg-sky-500/10 px-1.5 py-[1px] text-[10.5px] font-medium text-sky-200">
                    {entry.outcomeLabel}
                  </span>
                </span>
                <span className="shrink-0 text-[11px] tabular-nums text-slate-500">{clockTime(entry.at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

function idleLine(shift: ShiftState): string {
  if (shift.signedOut) return "Sign in to the dialer to start.";
  switch (shift.status) {
    case "ready":
      return "Waiting for the next person to answer…";
    case "paused":
      return "Paused. Press Resume to take calls.";
    case "wrap_up":
      return "Wrapping up the last call.";
    case "problem":
      return "The dialer is not dialing in this window.";
    default:
      return "Opening the dialer…";
  }
}

/** m:ss since `since`, ticking once a second (its own component, so only it re-renders). */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  const total = Math.max(0, Math.floor((now - since) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = h ? String(m).padStart(2, "0") : String(m);
  return (
    <span className="tabular-nums">
      {h ? `${h}:` : ""}
      {mm}:{String(s).padStart(2, "0")}
    </span>
  );
}

function capitalise(s: string): string {
  return s ? s[0].toUpperCase() + s.slice(1) : s;
}

function formatPhone(phone: string): string {
  const d = phone.replace(/\D/g, "");
  if (d.length === 11 && d.startsWith("1")) return `(${d.slice(1, 4)}) ${d.slice(4, 7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return phone || "Number not shown";
}

function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

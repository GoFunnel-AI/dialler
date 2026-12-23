/**
 * The running shift outside the Power Dialer page. The Shell mounts these once,
 * around whatever page is open:
 *
 * - `ShiftHost`: the shift's console and its dialer frame. It fills the page
 *   area on /dialer. On any other page it stays mounted at the same place and
 *   size, only invisible, because a frame that is removed, moved or reloaded
 *   ends the shift.
 * - `ShiftBar`: the slim bar above the other pages: status, Back to dialer, End shift.
 * - `EndShiftFirst`: the box shown when something needs the shift ended first
 *   (signing out, or calling a lead while on a call of the shift's own).
 */

import { useEffect, useRef } from "react";
import { Loader2, PhoneCall, Power } from "lucide-react";
import { useMatch } from "react-router-dom";
import { useCrm } from "../state/CrmContext";
import { useLockAwareNavigate } from "../lib/navigationLock";
import { isShiftInCall, shiftBarLabel } from "../lib/shiftState";
import { dismissEndFirst, endShift, hostShifts, useShift } from "../lib/shiftStore";
import { EndShiftButton, HeaderButton, ShiftConsole, StatusPill } from "./ShiftConsole";
import { Modal } from "./ui";

function useOnDialerPage(): boolean {
  return useMatch("/dialer") !== null;
}

export function ShiftHost() {
  const { running, lastShift } = useShift();
  const { flash } = useCrm();
  const visible = useOnDialerPage();

  useEffect(() => hostShifts(), []);

  // On /dialer the campaign list shows the summary; elsewhere say it ended.
  const said = useRef(lastShift);
  useEffect(() => {
    if (lastShift === said.current) return;
    said.current = lastShift;
    if (lastShift && !visible) flash(lastShift.reason ? `Shift ended: ${lastShift.reason}` : "Shift ended");
  }, [lastShift, visible, flash]);

  if (!running) return null;
  return (
    <div className={`absolute inset-0 ${visible ? "" : "invisible"}`} aria-hidden={visible ? undefined : true}>
      {/* A new key per link: a new shift is always a new frame. */}
      <ShiftConsole key={running.link.embedUrl} running={running} visible={visible} />
    </div>
  );
}

export function ShiftBar() {
  const { running } = useShift();
  const navigate = useLockAwareNavigate();
  const onDialerPage = useOnDialerPage();
  if (!running || onDialerPage) return null;
  return (
    // Controls sit on the left: the CRM's notification stack is fixed top-right.
    <div
      role="region"
      aria-label="Running shift"
      data-testid="shift-bar"
      className="glass-pane relative z-20 flex shrink-0 items-center gap-2 rounded-2xl px-4 py-2"
    >
      <StatusPill status={running.shift.status} ending={running.ending} label={shiftBarLabel(running.shift)} />
      <HeaderButton onClick={() => navigate("/dialer")}>
        <PhoneCall size={11} /> Back to dialer
      </HeaderButton>
      <EndShiftButton running={running} />
      <span className="mx-1 h-4 w-px bg-white/10" aria-hidden />
      <span className="min-w-0 truncate text-[12.5px] text-slate-300" title={running.campaign.name}>
        {running.campaign.name}
      </span>
    </div>
  );
}

export function EndShiftFirst() {
  const { running, endFirst } = useShift();
  const navigate = useLockAwareNavigate();
  if (!running || !endFirst) return null;
  const inCall = isShiftInCall(running.shift.status);
  const signingOut = endFirst === "sign-out";
  return (
    <Modal title="End your shift first" onClose={dismissEndFirst}>
      <div className="px-4 py-4">
        <p className="text-[13px] text-slate-300">
          {signingOut
            ? `You're on a shift on ${running.campaign.name}, and signing out would cut it off.`
            : `Your dialer is busy with your shift on ${running.campaign.name}, so it can't call this lead too.`}{" "}
          {inCall
            ? "You're on a call: finish it and save its outcome in the dialer, then end the shift."
            : signingOut
              ? "End the shift, then sign out."
              : "End the shift, then dial again."}
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <button
            type="button"
            onClick={dismissEndFirst}
            className="rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[12px] font-semibold text-slate-200 hover:border-white/20"
          >
            Keep my shift
          </button>
          {inCall ? (
            <button
              type="button"
              onClick={() => {
                dismissEndFirst();
                navigate("/dialer");
              }}
              className="inline-flex items-center gap-1 rounded-full bg-[#0a84ff] px-3 py-1 text-[12px] font-semibold text-white hover:bg-[#409cff]"
            >
              <PhoneCall size={11} /> Back to dialer
            </button>
          ) : (
            <button
              type="button"
              onClick={endShift}
              disabled={running.ending}
              className="inline-flex items-center gap-1 rounded-full bg-rose-500/90 px-3 py-1 text-[12px] font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {running.ending ? <Loader2 size={11} className="animate-spin" /> : <Power size={11} />}
              {running.ending ? "Ending…" : "End shift"}
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

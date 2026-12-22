/**
 * Power Dialer route (`/dialer`): a real GoFunnel auto-dial shift.
 *
 * Click a campaign (`ShiftPicker`) and the agent's GoFunnel dialer opens in a
 * frame on it, paused (`ShiftConsole`). The dialer calls through the
 * campaign's lists and puts whoever answers through to the agent inside the
 * frame; pacing, Do Not Call, calling hours and recording are the dialer's.
 *
 * The running shift is not drawn here but by `ShiftHost` in the Shell, over
 * this page's area, so it keeps running when the person opens another page.
 * When it ends, this page shows the campaigns again.
 *
 * Guide: GoFunnel dialer API, "Auto-dial in your app". A shift link works
 * once, for 60 seconds, so a new one is asked for each time.
 */

import { useEffect } from "react";
import { ShiftPicker } from "./ShiftPicker";
import { openShift, useShift } from "../lib/shiftStore";

export function PowerDialerPage() {
  useEffect(() => {
    document.title = "Power Dialer · License & Scale";
  }, []);

  const { running, lastShift } = useShift();
  if (running) return null;
  return <ShiftPicker lastShift={lastShift} onStarted={openShift} />;
}

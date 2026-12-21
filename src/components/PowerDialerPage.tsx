/**
 * Power Dialer route (`/dialer`): a real GoFunnel auto-dial shift.
 *
 * Pick a campaign (`ShiftPicker`), press Start shift, and the agent's GoFunnel
 * dialer opens in a frame on that campaign (`ShiftConsole`). The dialer calls
 * through the campaign's lists and puts whoever answers through to the agent
 * inside the frame; pacing, Do Not Call, calling hours and recording are the
 * dialer's. When the shift ends the page goes back to the picker.
 *
 * Guide: GoFunnel dialer API, "Auto-dial in your app". A shift link works
 * once, for 60 seconds, so a new one is asked for on every Start shift.
 */

import { useCallback, useEffect, useState } from "react";
import { ShiftConsole } from "./ShiftConsole";
import { ShiftPicker, type ShiftSummary } from "./ShiftPicker";
import type { ShiftCampaign, ShiftLink } from "../lib/shiftApi";

type View = { kind: "picker"; lastShift: ShiftSummary | null } | { kind: "shift"; link: ShiftLink; campaign: ShiftCampaign };

export function PowerDialerPage() {
  useEffect(() => {
    document.title = "Power Dialer · License & Scale";
  }, []);

  const [view, setView] = useState<View>({ kind: "picker", lastShift: null });
  const onEnded = useCallback((summary: ShiftSummary) => setView({ kind: "picker", lastShift: summary }), []);

  if (view.kind === "shift") {
    // A new key per link: a new shift is always a new frame.
    return <ShiftConsole key={view.link.embedUrl} link={view.link} campaign={view.campaign} onEnded={onEnded} />;
  }
  return (
    <ShiftPicker
      lastShift={view.lastShift}
      onStarted={(link, campaign) => setView({ kind: "shift", link, campaign })}
    />
  );
}

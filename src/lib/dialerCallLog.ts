/**
 * One timeline entry per click-to-call call, whichever side writes first.
 *
 * The setter logs a click-to-call call when it has ended and they marked it
 * (ClickToCallPanel → logDial). The dialer's own record of the same call
 * arrives through its webhook (`gf-call-<callId>`, api/webhooks/gofunnel.ts),
 * one to several minutes after hangup. When the webhook got here first, the
 * setter's log goes onto that record instead of making a second one (and when
 * the setter was first, the webhook adds itself to the setter's log).
 *
 * The dialer's call starts at `at` (to the minute), so a record from a little
 * before this call started up to now is this call.
 */

import type { Activity, DialerFacts } from "../types";

/** The dialer's start time is cut to the minute, and clocks differ a little. */
export const MATCH_BEFORE_START_MS = 2 * 60_000;
/** With no start time (the call rang in a dialer we couldn't follow), look back this far. */
export const MATCH_UNKNOWN_START_MS = 10 * 60_000;

/** The dialer's record of the call the setter is logging, if the webhook got here first. */
export function dialerCallToMerge(
  activities: Activity[],
  leadId: string,
  startedAtMs: number | null,
  nowMs: number,
): Activity | null {
  const from = (startedAtMs ?? nowMs - MATCH_UNKNOWN_START_MS) - MATCH_BEFORE_START_MS;
  let best: Activity | null = null;
  for (const a of activities) {
    if (a.leadId !== leadId || a.kind !== "call" || a.direction !== "outbound") continue;
    if (!a.dialer?.callId || a.dialer.fromCrm) continue;
    const at = Date.parse(a.at);
    if (!(at >= from && at <= nowMs + 60_000)) continue;
    if (!best || at > Date.parse(best.at)) best = a;
  }
  return best;
}

/** What the setter's log puts on the dialer's record: their outcome and name win. */
export function setterLogOnto(
  target: Activity,
  log: Pick<Activity, "user" | "outcome" | "durationSec" | "mode" | "fromMole" | "voicemailDrop">,
  requestId: string | null,
): Activity {
  const dialer: DialerFacts = { ...target.dialer, fromCrm: true };
  if (requestId) dialer.requestId = requestId;
  const merged: Activity = {
    ...target,
    user: log.user,
    outcome: log.outcome,
    // The dialer measures the call itself; the frame only from the first ring.
    durationSec: target.durationSec || log.durationSec,
    mode: log.mode,
    fromMole: log.fromMole,
    voicemailDrop: log.voicemailDrop,
    dialer,
  };
  if (!merged.voicemailDrop) delete merged.voicemailDrop;
  return merged;
}

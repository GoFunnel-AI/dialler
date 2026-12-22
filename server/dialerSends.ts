/**
 * The switch for what the CRM sends to the dialer by itself: Do Not Call
 * numbers (dncPush.ts), stops (pushStops.ts), new leads (pushLeads.ts) and
 * smart lists (listSync.ts).
 *
 * OFF unless the server env CRM_DIALER_SENDS is exactly "1", so the client's
 * people never reach a dialer workspace that isn't theirs: turn it on only
 * once GOFUNNEL_API_KEY is the client's own workspace. While off, a run
 * touches nothing on either side; the first run after it is turned on sends
 * everything that is due.
 */
export function dialerSendsOn(): boolean {
  return process.env.CRM_DIALER_SENDS === "1";
}

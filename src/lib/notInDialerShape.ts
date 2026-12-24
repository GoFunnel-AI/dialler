/**
 * Reading crm_engine_members rows for the "Not in dialer" chip
 * (src/lib/notInDialer.ts). Pure, so it can be tested without a browser.
 */

export interface NotInDialer {
  listId: string;
  reason: string;
}

interface MemberRow {
  lead_id?: unknown;
  list_id?: unknown;
  dialer_status?: unknown;
  dialer_reason?: unknown;
  exited_at?: unknown;
}

/** The leads on an engine list right now that the dialer refused, by lead id (first refusal wins). */
export function notInDialerByLead(rows: unknown): Map<string, NotInDialer> {
  const out = new Map<string, NotInDialer>();
  if (!Array.isArray(rows)) return out;
  for (const raw of rows as MemberRow[]) {
    if (!raw || raw.dialer_status !== "not_in_dialer" || raw.exited_at) continue;
    if (typeof raw.lead_id !== "string" || !raw.lead_id || out.has(raw.lead_id)) continue;
    const reason = typeof raw.dialer_reason === "string" && raw.dialer_reason.trim()
      ? raw.dialer_reason.trim()
      : "The dialer didn't take this lead.";
    out.set(raw.lead_id, { listId: typeof raw.list_id === "string" ? raw.list_id : "", reason });
  }
  return out;
}

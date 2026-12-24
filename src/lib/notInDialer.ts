import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "./supabase";
import { notInDialerByLead, type NotInDialer } from "./notInDialerShape";

export type { NotInDialer };

/**
 * "Not in dialer": a lead the list engine put on one of its lists, but the
 * dialer wouldn't take (crm_engine_members.dialer_status = 'not_in_dialer',
 * reason in dialer_reason). The team can read that table; it isn't on
 * Realtime yet (plan §2), so it is read once a minute while a screen shows a
 * chip. Nothing shows until the engine is switched on and fills the table.
 */

const REFRESH_MS = 60_000;
/** A bound on the read; refusals are rare (a list holds callable numbers). */
const MAX_ROWS = 2000;

let byLead = new Map<string, NotInDialer>();
const listeners = new Set<() => void>();
let users = 0;
let timer: ReturnType<typeof setInterval> | null = null;

async function load() {
  const { data, error } = await supabase
    .from("crm_engine_members")
    .select("lead_id, list_id, dialer_status, dialer_reason, exited_at")
    .eq("dialer_status", "not_in_dialer")
    .is("exited_at", null)
    .limit(MAX_ROWS);
  if (error) {
    // Before the engine tables exist, or offline: no chips, nothing breaks.
    console.warn("[not-in-dialer] could not read", error.message);
    return;
  }
  byLead = notInDialerByLead(data);
  for (const l of listeners) l();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The dialer's refusal for this lead while it's on an engine list, or null. */
export function useNotInDialer(leadId: string | undefined): NotInDialer | null {
  useEffect(() => {
    users++;
    if (users === 1) {
      void load();
      timer = setInterval(() => void load(), REFRESH_MS);
    }
    return () => {
      users--;
      if (users === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  const map = useSyncExternalStore(subscribe, () => byLead);
  return leadId ? (map.get(leadId) ?? null) : null;
}

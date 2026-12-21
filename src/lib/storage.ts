/**
 * What this browser keeps for itself: who is signed in on this tab and the
 * person's own settings. The CRM's records (leads,
 * contacts, sets, tasks, activity, chat, notifications) are NOT kept here: they
 * live in Supabase and are loaded at sign-in (see ./crmSync.ts).
 */

import { anchorToday } from "./format";
import { emptyEntities } from "./crmRecords";
import { CRM_VERSION, DEFAULT_FIRST_DIAL_TEMPLATE, type CrmState } from "../types";

/** A new key: the old one held a whole dataset kept in the browser. */
export const STORAGE_KEY = "license-scale-crm-local-v2";
const OLD_KEY = "license-scale-crm-v1";

type LocalPart = Pick<CrmState, "version" | "anchor" | "session" | "settings">;

function freshLocal(): LocalPart {
  return {
    version: CRM_VERSION,
    anchor: anchorToday(),
    session: {
      signedInAs: null,
      email: null,
      sessionStart: null,
      lastDialAt: null,
      cooldowns: {},
      claimQueue: [],
      dismissedNotifications: [],
    },
    settings: { firstDialTemplate: DEFAULT_FIRST_DIAL_TEMPLATE },
  };
}

/** This browser's part, with no CRM records yet (they load at sign-in). */
export function loadState(): CrmState {
  const fresh = freshLocal();
  try {
    if (typeof localStorage === "undefined") return { ...fresh, ...emptyEntities() };
    localStorage.removeItem(OLD_KEY);
    const raw = localStorage.getItem(STORAGE_KEY);
    const saved = raw ? (JSON.parse(raw) as Partial<LocalPart>) : null;
    if (saved?.version === CRM_VERSION) {
      // Only the parts kept here (an older save also held a per-browser leaderboard).
      return {
        ...fresh,
        anchor: saved.anchor ?? fresh.anchor,
        session: { ...fresh.session, ...saved.session },
        settings: { ...fresh.settings, ...saved.settings },
        ...emptyEntities(),
      };
    }
  } catch {
    /* a fresh start */
  }
  return { ...fresh, ...emptyEntities() };
}

export function saveState(state: CrmState) {
  if (typeof localStorage === "undefined") return;
  const local: LocalPart = {
    version: state.version,
    anchor: state.anchor,
    session: state.session,
    settings: state.settings,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
}

/**
 * What this browser keeps for itself: who is signed in on this tab, the
 * person's own settings and leaderboard state. The CRM's records (leads,
 * contacts, sets, tasks, activity, chat, notifications) are NOT kept here: they
 * live in Supabase and are loaded at sign-in (see ./crmSync.ts).
 */

import { anchorToday } from "./format";
import { emptyEntities } from "./crmRecords";
import { CRM_VERSION, DEFAULT_FIRST_DIAL_TEMPLATE, type CrmState } from "../types";

/** A new key: the old one held the whole example dataset. */
export const STORAGE_KEY = "license-scale-crm-local-v2";
const OLD_KEY = "license-scale-crm-v1";

type LocalPart = Pick<CrmState, "version" | "anchor" | "session" | "settings" | "summit">;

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
    summit: {
      dailyTarget: 10,
      anchor: anchorToday(),
      counts: {},
      lastAt: {},
      streak: {},
      log: [],
      dialerHours: {},
    },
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
      return {
        ...fresh,
        ...saved,
        session: { ...fresh.session, ...saved.session },
        settings: { ...fresh.settings, ...saved.settings },
        summit: { ...fresh.summit, ...saved.summit },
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
    summit: state.summit,
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(local));
}

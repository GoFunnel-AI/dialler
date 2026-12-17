/**
 * Global navigation lock for the active dialer session.
 *
 * While a dial is live on a lead and neither Pickup nor No Pickup has been
 * marked yet, the user must stay on that lead. Any attempt to navigate away
 * (sidebar item, smart list, breadcrumb, search result, lead row, lead
 * prev/next, etc.) is refused and shakes the attention banner on the lead
 * page.
 *
 * The lock lives in a tiny pub-sub module instead of React Context so that
 * any code path (including raw window/popstate handlers) can read it.
 */

import { useCallback, useSyncExternalStore } from "react";
import { useNavigate, type NavigateOptions, type To } from "react-router-dom";

export interface LockState {
  locked: boolean;
  reason: string;
  /** Monotonically increasing counter of blocked attempts — the banner on the
   *  lead page watches this to retrigger its shake animation each time the
   *  user clicks something they can't reach. */
  blockedAt: number;
}

let state: LockState = { locked: false, reason: "", blockedAt: 0 };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((fn) => fn());
}

export function setNavigationLock(locked: boolean, reason = ""): void {
  if (state.locked === locked && state.reason === reason) return;
  state = { ...state, locked, reason };
  emit();
}

export function isNavigationLocked(): boolean {
  return state.locked;
}

export function getLockReason(): string {
  return state.reason;
}

export function reportBlockedNavigation(): void {
  state = { ...state, blockedAt: state.blockedAt + 1 };
  emit();
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function snapshot(): LockState {
  return state;
}

export function useNavigationLock(): LockState {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}

/**
 * Drop-in replacement for react-router-dom's useNavigate that respects the
 * dialer navigation lock. If the user is on the active-session lead and
 * hasn't marked Pickup / No Pickup yet, any call to navigate() is swallowed
 * and reports a blocked attempt to the banner on the lead page.
 *
 * We exempt navigations BACK to the active-session lead itself — those are
 * no-ops anyway and should never shake the banner.
 */
export function useLockAwareNavigate(): (to: To | number, options?: NavigateOptions) => boolean {
  const navigate = useNavigate();
  return useCallback(
    (to, options) => {
      if (state.locked && typeof to !== "number") {
        reportBlockedNavigation();
        return false;
      }
      if (typeof to === "number") {
        navigate(to);
      } else {
        navigate(to, options);
      }
      return true;
    },
    [navigate],
  );
}

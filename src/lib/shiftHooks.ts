/**
 * Browser-side helpers for a running auto-dial shift (Power Dialer page).
 *
 * - `useActivePing`: tells the dialer frame `active` about once a minute while
 *   the person is working in the CRM (tab visible, clicked / typed / scrolled
 *   in the last few minutes), so reading a lead is not counted as away. It
 *   never makes an agent ready; the dialer's own idle rules still apply.
 * - `useShiftLock`: removing the frame ends the shift, so the page can't be
 *   left (in-app) while a shift runs, and a reload / tab close asks first.
 * - `useElementSize`: the frame needs ≥ 1100 px for the dialer's full console.
 */

import { useEffect, useRef, useState, type RefObject } from "react";
import { reportBlockedNavigation, setNavigationLock } from "./navigationLock";

export const ACTIVE_PING_MS = 60_000;
/** Input this recent counts as "working in the CRM". */
export const RECENT_INPUT_MS = 3 * 60_000;

const INPUT_EVENTS = ["pointerdown", "keydown", "wheel", "touchstart"] as const;

export function useActivePing(send: () => void, enabled: boolean): void {
  const sendRef = useRef(send);
  sendRef.current = send;

  useEffect(() => {
    if (!enabled) return;
    let lastInput = Date.now();
    const onInput = () => {
      lastInput = Date.now();
    };
    for (const name of INPUT_EVENTS) window.addEventListener(name, onInput, { capture: true, passive: true });
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastInput > RECENT_INPUT_MS) return;
      sendRef.current();
    }, ACTIVE_PING_MS);
    return () => {
      window.clearInterval(timer);
      for (const name of INPUT_EVENTS) window.removeEventListener(name, onInput, { capture: true });
    };
  }, [enabled]);
}

/**
 * While `enabled` the person stays on this page, because removing the dialer
 * frame ends the shift:
 * - the CRM's navigation lock is on, so the sidebar, the search and the user
 *   menu refuse to leave (each refusal is reported: `useNavigationLock().blockedAt`);
 * - any other in-app link click is refused and reported the same way;
 * - the browser's Back lands on a copy of this page's history entry, so the
 *   page stays (and is reported);
 * - a reload / tab close shows the browser's "leave site?" box.
 * Links that open a new tab are left alone. End the shift to leave.
 */
export function useShiftLock(enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    setNavigationLock(true, "An auto-dial shift is running. End the shift first.");

    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    // Capture phase on document: runs before React Router's <Link> handler.
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin === window.location.origin && url.pathname === window.location.pathname) return;
      event.preventDefault();
      event.stopPropagation();
      reportBlockedNavigation();
    };
    // Back: a copy of the current entry (same URL, same router state) sits on
    // top, so Back only steps onto the same page; put the copy back each time.
    const pushCopy = () => window.history.pushState(window.history.state, "", window.location.href);
    pushCopy();
    const onPopState = () => {
      pushCopy();
      reportBlockedNavigation();
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onClick, true);
    return () => {
      setNavigationLock(false, "");
      window.removeEventListener("beforeunload", onBeforeUnload);
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick, true);
    };
  }, [enabled]);
}

export function useElementSize(ref: RefObject<HTMLElement | null>): { width: number; height: number } {
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const read = () => {
      const width = Math.floor(el.clientWidth);
      const height = Math.floor(el.clientHeight);
      setSize((prev) => (prev.width === width && prev.height === height ? prev : { width, height }));
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

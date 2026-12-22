/**
 * Browser-side helpers for a running auto-dial shift (`ShiftConsole`).
 *
 * - `useActivePing`: tells the dialer frame `active` about once a minute while
 *   the person is working in the CRM (tab visible, clicked / typed / scrolled
 *   in the last few minutes), so reading a lead is not counted as away. It
 *   never makes an agent ready; the dialer's own idle rules still apply.
 * - `useUnloadWarning`: a reload / tab close ends the shift, so it asks first.
 * - `useElementSize`: the frame needs ≥ 1100 px for the dialer's full console.
 */

import { useEffect, useRef, useState, type RefObject } from "react";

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

/** A reload or closing the tab ends the shift, so the browser's "leave site?" box asks first. */
export function useUnloadWarning(): void {
  useEffect(() => {
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);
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

/**
 * DialerFrame — the GoFunnel dialer in an iframe. All real dialing happens
 * inside this frame; the CRM only listens to what it says and, for an
 * auto-dial shift, sends it pause / resume / end_shift.
 *
 * Protocol (GoFunnel dialer API guide, "Click-to-call" and "Auto-dial in your app"):
 * - frame → page: `{ source: 'gofunnel-dialer', type, ... }`
 *   call_started, call_ended, signed_in, signed_out, ringing, connected,
 *   on_hold, off_hold, call_failed, outcome_saved, height,
 *   shift_status, call_lead, shift_ended.
 * - page → frame: `{ source: 'gofunnel-dialer-host', type }` to the frame's origin:
 *   theme, active, pause, resume, end_shift.
 *
 * `embedUrl` works once, for 60 seconds: get a fresh one from the server each
 * time the frame is (re)mounted. Keep the frame mounted for a whole call or
 * shift: removing it ends the shift.
 *
 * While mounted it keeps the CRM's 10-minute idle sign-out from firing
 * (activity inside the cross-origin frame is invisible to this page).
 */

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useCrm } from "../state/CrmContext";

/** While a dialer frame is open, count as active this often (the CRM signs out after 10 idle minutes). */
const KEEP_ACTIVE_MS = 60_000;

export interface DialerMessage {
  source: "gofunnel-dialer";
  type: string;
  [key: string]: unknown;
}

export interface DialerFrameHandle {
  /** Send `{ source: 'gofunnel-dialer-host', type, ...extra }` to the frame. */
  post: (type: string, extra?: Record<string, unknown>) => void;
}

interface Props {
  embedUrl: string;
  onMessage?: (message: DialerMessage) => void;
  /** Height to use until the frame reports its own (and when it reports `height: null`). */
  height?: number;
  /** Follow the frame's `height` messages (custom looks only). */
  autoHeight?: boolean;
  className?: string;
  title?: string;
}

export const DialerFrame = forwardRef<DialerFrameHandle, Props>(function DialerFrame(
  { embedUrl, onMessage, height = 720, autoHeight = false, className, title = "Dialer" },
  ref,
) {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [reported, setReported] = useState<number | null>(null);
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;
  const { touchDial } = useCrm();
  const touchRef = useRef(touchDial);
  touchRef.current = touchDial;

  // Clicks inside the frame never reach this page, so the CRM's idle sign-out
  // would fire while someone works only in the dialer, and signing out removes
  // the frame (ending a shift or call). An open frame counts as activity.
  useEffect(() => {
    touchRef.current();
    const id = window.setInterval(() => touchRef.current(), KEEP_ACTIVE_MS);
    return () => window.clearInterval(id);
  }, []);

  const origin = safeOrigin(embedUrl);
  const src = crmLook(embedUrl);

  useImperativeHandle(
    ref,
    () => ({
      post(type, extra = {}) {
        const target = frameRef.current?.contentWindow;
        if (!target || !origin) return;
        target.postMessage({ source: "gofunnel-dialer-host", type, ...extra }, origin);
      },
    }),
    [origin],
  );

  useEffect(() => {
    function listen(event: MessageEvent) {
      if (event.source !== frameRef.current?.contentWindow) return;
      if (origin && event.origin !== origin) return;
      const data = event.data as Partial<DialerMessage> | null;
      if (!data || data.source !== "gofunnel-dialer" || typeof data.type !== "string") return;
      if (data.type === "height") {
        const h = (data as { height?: unknown }).height;
        setReported(typeof h === "number" && h > 0 ? h : null);
      }
      touchRef.current();
      onMessageRef.current?.(data as DialerMessage);
    }
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [origin]);

  return (
    <iframe
      ref={frameRef}
      src={src}
      title={title}
      allow="microphone; autoplay"
      className={className}
      style={{ width: "100%", height: autoHeight && reported ? reported : height, border: 0, colorScheme: "normal" }}
    />
  );
});

/**
 * The CRM's own colours for the dialer inside the frame (six hex digits, no #).
 * GoFunnel uses them only while this workspace's look is `custom`; until then
 * the dialer is simply dark. Colours it can't read on each other are adjusted there.
 */
const CRM_COLOURS = {
  background: "141416",
  surface: "1c1c1e",
  border: "2e2e31",
  text: "f5f5f7",
  mutedText: "a1a1aa",
  accent: "0a84ff",
};

/** The dialer dressed like the CRM around it. */
function crmLook(url: string): string {
  try {
    const u = new URL(url);
    u.searchParams.set("theme", "dark");
    u.searchParams.set("colors", Object.entries(CRM_COLOURS).map((pair) => pair.join("-")).join("_"));
    // See-through rounded panels, like the CRM's own; the page shows between them.
    u.searchParams.set("style", "glass");
    return u.toString();
  } catch {
    return url;
  }
}

function safeOrigin(url: string): string | null {
  try {
    return new URL(url).origin;
  } catch {
    return null;
  }
}

import { useEffect, useState } from "react";

/**
 * Tells an open tab that a newer CRM has been deployed. A tab keeps running the
 * code it loaded, so without this someone who never reloads keeps seeing an old
 * version. The deployed index.html names the app's main script by a hash that
 * changes with every build: when it differs from the one this tab runs, a new
 * version is out.
 */

/** The main script's path in an index.html, e.g. "/assets/index-CHtNXSsg.js". */
export function bundleFromHtml(html: string): string | null {
  const m = html.match(/<script\b[^>]*\btype="module"[^>]*\bsrc="(\/assets\/[^"]+\.js)"/);
  return m ? m[1]! : null;
}

/** The main script this tab is running; null on the dev server (no built assets). */
function runningBundle(): string | null {
  const s = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
  return s ? new URL(s.src, location.href).pathname : null;
}

const CHECK_EVERY_MS = 60_000;

/** True once a newer version than this tab's has been deployed. */
export function useNewVersionReady(): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const running = runningBundle();
    if (!running) return;
    let stopped = false;
    const check = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      try {
        const res = await fetch(`/?version-check=${Date.now()}`, { cache: "no-store" });
        if (!res.ok) return;
        const latest = bundleFromHtml(await res.text());
        if (!stopped && latest && latest !== running) setReady(true);
      } catch {
        /* offline: try again next time */
      }
    };
    const onVisible = () => void check();
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    void check();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return ready;
}

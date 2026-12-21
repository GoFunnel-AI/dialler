/**
 * The Reports page's dialer numbers in the browser: `useDialerReport(range)`
 * asks `/api/dialer/report` and says where it is (loading, ready, not
 * connected yet, or an error with a message fit to show).
 */

import { useEffect, useState } from "react";
import { ServerApiError, serverApi } from "./serverApi";
import type { DialerRange, DialerReport } from "./dialerReportShape";

export type DialerReportState =
  | { status: "loading" }
  | { status: "ready"; report: DialerReport }
  | { status: "not_connected"; message: string }
  | { status: "error"; message: string };

export function useDialerReport(range: DialerRange): { state: DialerReportState; retry: () => void } {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; state: DialerReportState } | null>(null);
  const key = `${range}:${attempt}`;

  useEffect(() => {
    let current = true;
    serverApi<DialerReport>(`/api/dialer/report?range=${range}`).then(
      (report) => {
        if (current) setResult({ key, state: { status: "ready", report } });
      },
      (err: unknown) => {
        if (!current) return;
        const message = err instanceof Error && err.message ? err.message : "Could not load the dialer numbers.";
        const notConnected = err instanceof ServerApiError && err.code === "dialer_not_configured";
        setResult({ key, state: notConnected ? { status: "not_connected", message } : { status: "error", message } });
      },
    );
    return () => {
      current = false;
    };
  }, [key, range]);

  return {
    // Until this range's answer is in, it is loading (never the last range's numbers).
    state: result?.key === key ? result.state : { status: "loading" },
    retry: () => setAttempt((n) => n + 1),
  };
}

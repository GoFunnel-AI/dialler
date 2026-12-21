/**
 * The dialer's numbers in the browser. `useDialerReport(range)` (the Reports
 * page) asks `/api/dialer/report` and says where it is (loading, ready, not
 * connected yet, or an error with a message fit to show). `useMyDialsToday()`
 * (the top bar) reads the caller's own dials from the same answer.
 */

import { useEffect, useState } from "react";
import { ServerApiError, serverApi } from "./serverApi";
import { NOT_OBSERVED, type DialerRange, type DialerReport, type DialerReportWithMe, type MyDials } from "./dialerReportShape";

const messageOf = (err: unknown) =>
  err instanceof Error && err.message ? err.message : "Could not load the dialer numbers.";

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
        const message = messageOf(err);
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

export type MyDialsState =
  | { status: "loading" }
  | { status: "ready"; me: MyDials }
  | { status: "error"; message: string };

/** The server keeps each report 60 s, so asking more often would only repeat it. */
const MY_DIALS_EVERY_MS = 60_000;

/**
 * The signed-in person's own dials today (`me` on `/api/dialer/report?range=today`).
 * Asked when the page opens, then 60 s after the last ask, only while the tab
 * is visible (a hidden tab asks again as soon as it is shown, if 60 s have
 * passed). One ask at a time. While a new answer is on its way the last one
 * stays; a failed ask replaces it with the error.
 */
export function useMyDialsToday(): MyDialsState {
  const [state, setState] = useState<MyDialsState>({ status: "loading" });

  useEffect(() => {
    let alive = true;
    let asking = false;
    let lastAsked = -Infinity;
    let timer: number | undefined;

    function plan() {
      window.clearTimeout(timer);
      if (!alive || asking || document.visibilityState !== "visible") return;
      timer = window.setTimeout(ask, Math.max(0, lastAsked + MY_DIALS_EVERY_MS - Date.now()));
    }

    async function ask() {
      asking = true;
      lastAsked = Date.now();
      try {
        const answer = await serverApi<DialerReportWithMe>("/api/dialer/report?range=today");
        const me = answer.me ?? { dials: NOT_OBSERVED, why: "The server sent no dials for you." };
        if (alive) setState({ status: "ready", me });
      } catch (err) {
        if (alive) setState({ status: "error", message: messageOf(err) });
      } finally {
        asking = false;
        plan();
      }
    }

    plan();
    document.addEventListener("visibilitychange", plan);
    return () => {
      alive = false;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", plan);
    };
  }, []);

  return state;
}

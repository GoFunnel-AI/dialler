/** The calls typed into the closers' Google Calendars, for one week (server: api/calendar/google.ts). */

import { useEffect, useState } from "react";
import type { GoogleCall } from "./calendar";
import { serverApi } from "./serverApi";

type Answer = { on: false } | { on: true; calls: GoogleCall[]; unreadable: string[] };

const WEEK_MS = 7 * 24 * 3600_000;
const NONE: { calls: GoogleCall[]; unreadable: string[] } = { calls: [], unreadable: [] };

export function useGoogleCalls(weekStartISO: string) {
  const [week, setWeek] = useState(NONE);

  useEffect(() => {
    let gone = false;
    let timer = 0;
    setWeek(NONE);
    const from = Date.parse(weekStartISO);
    // An hour over, for the week the clocks go back.
    const path = `/api/calendar/google?from=${from}&to=${from + WEEK_MS + 3600_000}`;
    const load = async () => {
      let again = true;
      try {
        const answer = await serverApi<Answer>(path);
        if (gone) return;
        if (answer.on) setWeek({ calls: answer.calls, unreadable: answer.unreadable });
        else again = false;
      } catch (err) {
        console.warn("[google-calls]", (err as Error).message); // keep what's shown, try again
      }
      if (!gone && again) timer = window.setTimeout(load, 60_000);
    };
    void load();
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [weekStartISO]);

  return week;
}

/**
 * Book Them In through Calendly (server: api/calendly/booking.ts): whether it
 * is on, who can be picked, and one week's open times.
 */

import { useCallback, useEffect, useState } from "react";
import { serverApi } from "./serverApi";

export type CalendlyWeek =
  | { on: false; preview?: undefined }
  | { on: boolean; preview: boolean; closers: string[]; minutes: number; times: string[] };

export interface CalendlyBooked {
  /** The id the CRM's set must have: the Calendly sync uses the same one. */
  setId: string;
  closer: string;
  startTime: string;
}

/** An admin can look at it while it is off: `?calendly=preview` in the page's address. */
const previewAsked = () => new URLSearchParams(window.location.search).get("calendly") === "preview";

const DAY_MS = 24 * 3600_000;

export function useCalendlyWeek(closer: string, weekStartISO: string) {
  const [week, setWeek] = useState<CalendlyWeek | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    let gone = false;
    setLoading(true);
    setError("");
    const from = Date.parse(weekStartISO);
    // An hour over, for the week the clocks go back.
    const query = new URLSearchParams({ from: String(from), to: String(from + 7 * DAY_MS + 3600_000), closer });
    if (previewAsked()) query.set("preview", "1");
    serverApi<CalendlyWeek>(`/api/calendly/booking?${query}`)
      .then((w) => !gone && setWeek(w))
      .catch((err: Error) => !gone && setError(err.message))
      .finally(() => !gone && setLoading(false));
    return () => {
      gone = true;
    };
  }, [closer, weekStartISO, tries]);

  const reload = useCallback(() => setTries((n) => n + 1), []);
  return { week, error, loading, reload };
}

export function bookInCalendly(body: {
  leadId: string;
  closer: string;
  startTime: string;
  email: string;
  phone: string;
  timezone: string;
  bookedVia: string;
}): Promise<CalendlyBooked> {
  return serverApi<CalendlyBooked>("/api/calendly/booking", { body });
}

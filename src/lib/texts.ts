/**
 * Texting a lead from the browser, through this app's `/api/texts` (which
 * sends through the dialer). Texting is switched off until an admin turns it
 * on; the server refuses every text until then, and the screens say so first.
 */

import { useEffect, useState } from "react";
import type { Activity } from "../types";
import { serverApi } from "./serverApi";

/** The server's own words while texting is off (server/texts.ts). */
export const TEXTING_OFF_MESSAGE = "Texting isn't switched on yet. Ask an admin.";

/** The dialer's limit for one text. */
export const MAX_TEXT_CHARS = 1600;

let asked: Promise<boolean> | null = null;

/** Whether texting is switched on. Asked once per page load (again after a failed ask). */
export function textingEnabled(): Promise<boolean> {
  asked ??= serverApi<{ enabled?: boolean }>("/api/texts").then(
    (answer) => answer.enabled === true,
    (err: unknown) => {
      asked = null;
      throw err;
    },
  );
  return asked;
}

export type TextingStatus = { state: "checking" } | { state: "on" } | { state: "off" } | { state: "unknown"; message: string };

/** `textingEnabled()` for a screen. */
export function useTextingStatus(): TextingStatus {
  const [status, setStatus] = useState<TextingStatus>({ state: "checking" });
  useEffect(() => {
    let live = true;
    textingEnabled().then(
      (on) => live && setStatus({ state: on ? "on" : "off" }),
      (err: unknown) => live && setStatus({ state: "unknown", message: err instanceof Error ? err.message : "Couldn't check whether texting is on." }),
    );
    return () => {
      live = false;
    };
  }, []);
  return status;
}

/**
 * Sends one text and returns it as logged on the lead's timeline (it also
 * arrives there live). Throws a ServerApiError whose message is fit to show.
 */
export async function sendText(text: { leadId: string; contactId: string; body: string; idempotencyKey: string; auto?: boolean }): Promise<Activity> {
  const { activity } = await serverApi<{ activity: Activity }>("/api/texts", { body: text });
  return activity;
}

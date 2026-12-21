/**
 * The pure parts of texting from the CRM: filling a template's {tokens} and
 * the retry-safe key for one text. The sending itself is in `texts.ts`.
 */

import type { Lead } from "../types";
import { firstName } from "./format";

/** {FirstName}, {Resource} and {User} filled in for this lead and sender. */
export function fillTemplate(text: string, lead: Pick<Lead, "name" | "optInResource">, me: string): string {
  return text
    .replaceAll("{FirstName}", firstName(lead.name))
    .replaceAll("{Resource}", lead.optInResource || "the resource")
    .replaceAll("{User}", firstName(me));
}

export interface TextAttempt {
  body: string;
  key: string;
}

/**
 * The key for sending `body`: the last attempt's key while the words are the
 * same (a retry is answered from the first send, never sent twice), a new one
 * once they change (the dialer refuses an old key with new words).
 */
export function attemptFor(last: TextAttempt | null, body: string, newKey: () => string): TextAttempt {
  return last && last.body === body ? last : { body, key: newKey() };
}

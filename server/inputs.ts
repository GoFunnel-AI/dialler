/**
 * Checks shared by the endpoints that ask the dialer to reach a lead
 * (click-to-call, texts): the phone rule and the retry-safe request key.
 */

import { createHash } from "node:crypto";
import { national10 } from "../src/lib/callable.js";

/** A US number as the dialer wants it: 10 digits, no +1. Null when it isn't one (the shared rule in src/lib/callable.ts). */
export function usPhone10(input: unknown): string | null {
  return national10(input);
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The browser's key, tied to this person: GoFunnel replays the first answer
 * for a key it has seen, so a key copied from someone else must never match
 * theirs (a call answer holds a sign-in link for their dialer).
 */
export function scopedKey(userId: string, clientKey: string): string {
  const h = createHash("sha256").update(`${userId}:${clientKey.toLowerCase()}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

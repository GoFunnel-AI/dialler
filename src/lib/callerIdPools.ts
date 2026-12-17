/**
 * Auto-matched outbound Caller ID pools (UK +44 / US +1).
 *
 * Raff's reps dial leads in both regions. A UK lead that sees a US +1
 * number on their phone almost never picks up — localized Caller ID
 * massively lifts pickup rates. The DialerBar auto-matches the outbound
 * number to the lead's country based on their phone prefix, and the rep
 * can override per call from a dropdown on the Caller ID pill. Both
 * pools, the per-lead overrides, and the "auto-match" master toggle
 * live in `localStorage` on this device.
 *
 * This is the single source of truth for every surface that renders or
 * mutates a Caller ID: the DialerBar pill + popover, the Settings →
 * Phone & Voicemail · Caller ID Number Pools card, and any future
 * reporting that groups dial activity by number.
 */

import { useSyncExternalStore } from "react";

export type PhoneCountry = "US" | "UK";

export interface CallerIdNumber {
  id: string;
  country: PhoneCountry;
  /** E.164 digits only (`+13055550142`). Used for matching. */
  e164: string;
  /** How the number renders in the DialerBar + Settings (`+1 (305) 555-0142`). */
  display: string;
  /** Human geo label (`Miami, FL` / `London, UK`). */
  label: string;
  /** Inactive numbers are excluded from the auto-match pool + override list. */
  active: boolean;
  /** Exactly one primary per country; the auto-match picks it first. */
  primary: boolean;
}

export interface CallerIdSettings {
  autoMatch: boolean;
  numbers: CallerIdNumber[];
  /** Per-lead override: lead id → caller id number id. */
  overrides: Record<string, string>;
}

const DEFAULT_SETTINGS: CallerIdSettings = {
  autoMatch: true,
  numbers: [
    { id: "us-primary",   country: "US", e164: "+13055550142", display: "+1 (305) 555-0142", label: "Miami, FL",    active: true, primary: true },
    { id: "us-nyc",       country: "US", e164: "+12125550198", display: "+1 (212) 555-0198", label: "New York, NY", active: true, primary: false },
    { id: "us-austin",    country: "US", e164: "+15125550167", display: "+1 (512) 555-0167", label: "Austin, TX",   active: true, primary: false },
    { id: "uk-london",    country: "UK", e164: "+442079460821", display: "+44 20 7946 0821", label: "London, UK",     active: true, primary: true },
    { id: "uk-manchester", country: "UK", e164: "+441614960314", display: "+44 161 496 0314", label: "Manchester, UK", active: true, primary: false },
  ],
  overrides: {},
};

const STORAGE_KEY = "lsc.callerIdSettings.v1";

let cached: CallerIdSettings | null = null;
const listeners = new Set<() => void>();

function readStore(): CallerIdSettings {
  if (cached) return cached;
  if (typeof localStorage === "undefined") {
    cached = structuredClone(DEFAULT_SETTINGS);
    return cached;
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      cached = structuredClone(DEFAULT_SETTINGS);
      return cached;
    }
    const parsed = JSON.parse(raw) as Partial<CallerIdSettings>;
    cached = {
      autoMatch: parsed.autoMatch ?? DEFAULT_SETTINGS.autoMatch,
      numbers:
        Array.isArray(parsed.numbers) && parsed.numbers.length > 0
          ? parsed.numbers.map((n) => ({ ...n }))
          : structuredClone(DEFAULT_SETTINGS.numbers),
      overrides: parsed.overrides ?? {},
    };
    return cached;
  } catch {
    cached = structuredClone(DEFAULT_SETTINGS);
    return cached;
  }
}

function writeStore(next: CallerIdSettings) {
  cached = next;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    /* localStorage can throw in private mode; accept the in-memory update. */
  }
  listeners.forEach((fn) => fn());
}

function subscribe(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Detect the lead's country from their phone. Defaults to US for US phone
 *  formats and unknown shapes — Raff's book is majority US. */
export function phoneCountry(phone: string | undefined | null): PhoneCountry {
  if (!phone) return "US";
  const stripped = phone.replace(/[^\d+]/g, "");
  if (stripped.startsWith("+44") || stripped.startsWith("0044")) return "UK";
  // Bare UK mobile (no +): 11-digit that starts with 07 — also UK. Our seed
  // data uses the E.164 form (+44…), but hand-entered numbers may skip it.
  if (/^0?7\d{9}$/.test(stripped) && stripped.length >= 11) return "UK";
  return "US";
}

/** Primary active number of the requested country, or the first active one. */
function primaryOf(country: PhoneCountry, numbers: CallerIdNumber[]): CallerIdNumber | undefined {
  const pool = numbers.filter((n) => n.country === country && n.active);
  return pool.find((n) => n.primary) ?? pool[0];
}

/** What number the dialer would pick for this lead, honouring overrides. */
export function resolveCallerIdForLead(
  settings: CallerIdSettings,
  leadId: string | undefined,
  leadPhone: string | undefined | null,
): { number: CallerIdNumber | undefined; isManual: boolean; autoCountry: PhoneCountry } {
  const autoCountry = phoneCountry(leadPhone);
  if (leadId) {
    const overrideId = settings.overrides[leadId];
    if (overrideId) {
      const picked = settings.numbers.find((n) => n.id === overrideId);
      if (picked && picked.active) {
        return { number: picked, isManual: true, autoCountry };
      }
    }
  }
  if (!settings.autoMatch) {
    // Auto-match off — always dial from the US primary (Raff's home base).
    return { number: primaryOf("US", settings.numbers), isManual: false, autoCountry };
  }
  return {
    number: primaryOf(autoCountry, settings.numbers),
    isManual: false,
    autoCountry,
  };
}

/** React hook — subscribe to the whole settings object. */
export function useCallerIdSettings(): CallerIdSettings {
  return useSyncExternalStore(subscribe, readStore, readStore);
}

// ------------------------------------------------------------------ mutations

export function setAutoMatch(on: boolean): void {
  const current = readStore();
  // Turning auto-match off should NOT drop existing per-lead overrides — reps
  // may still want them. Turning it on also keeps overrides (a manual pick
  // always wins).
  writeStore({ ...current, autoMatch: on });
}

export function addCallerIdNumber(input: {
  country: PhoneCountry;
  display: string;
  label: string;
}): void {
  const current = readStore();
  const normalized = input.display.trim();
  if (!normalized) return;
  const siblingPool = current.numbers.filter((n) => n.country === input.country);
  const next: CallerIdNumber = {
    id: `cid_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    country: input.country,
    e164: normalized.replace(/[^\d+]/g, ""),
    display: normalized,
    label: input.label.trim(),
    active: true,
    primary: siblingPool.length === 0, // first number in a country is primary
  };
  writeStore({ ...current, numbers: [...current.numbers, next] });
}

export function removeCallerIdNumber(id: string): void {
  const current = readStore();
  const removed = current.numbers.find((n) => n.id === id);
  if (!removed) return;
  const remaining = current.numbers.filter((n) => n.id !== id);
  // Promote the first active same-country number to primary if we removed it.
  if (removed.primary) {
    const sibling = remaining.find((n) => n.country === removed.country && n.active);
    if (sibling) sibling.primary = true;
  }
  // Clear overrides pointing at the removed number.
  const overrides: Record<string, string> = {};
  for (const [leadId, numId] of Object.entries(current.overrides)) {
    if (numId !== id) overrides[leadId] = numId;
  }
  writeStore({ ...current, numbers: remaining, overrides });
}

export function toggleCallerIdActive(id: string): void {
  const current = readStore();
  const next = current.numbers.map((n) => (n.id === id ? { ...n, active: !n.active } : n));
  // If we just deactivated a primary, demote it and promote another active
  // same-country sibling.
  const toggled = next.find((n) => n.id === id);
  if (toggled && !toggled.active && toggled.primary) {
    toggled.primary = false;
    const sibling = next.find((n) => n.country === toggled.country && n.active && n.id !== id);
    if (sibling) sibling.primary = true;
  }
  writeStore({ ...current, numbers: next });
}

export function setCallerIdPrimary(country: PhoneCountry, id: string): void {
  const current = readStore();
  const target = current.numbers.find((n) => n.id === id);
  if (!target || target.country !== country || !target.active) return;
  const next = current.numbers.map((n) =>
    n.country === country ? { ...n, primary: n.id === id } : n,
  );
  writeStore({ ...current, numbers: next });
}

/** Set (or clear with `null`) the per-lead Caller ID override. */
export function setCallerIdOverride(leadId: string, numberId: string | null): void {
  const current = readStore();
  const overrides = { ...current.overrides };
  if (numberId === null) delete overrides[leadId];
  else overrides[leadId] = numberId;
  writeStore({ ...current, overrides });
}

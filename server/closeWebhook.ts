/**
 * Close's webhooks for the list engine (plan §5.2): checking the signature, reading an event and deciding what it
 * does. Pure (no database, no network); the receiving function is api/webhooks/close.ts and the writes are in
 * server/closeWebhookStore.ts.
 *
 * What Close sends (developer.close.com, "Webhooks" and "Event log", read 2026-12-24):
 * - a POST with `{ subscription_id, event: { id: "ev_…", object_type, action, object_id, lead_id, date_created,
 *   date_updated, data, previous_data, changed_fields, meta, … } }`;
 * - headers `close-sig-hash` (hex HMAC-SHA256) and `close-sig-timestamp`; the HMAC is over the timestamp followed by
 *   the raw body, keyed with the subscription's `signature_key` decoded from hex;
 * - 2xx within 15 s, else retried with backoff for up to 72 hours. Order isn't guaranteed, and one event can be
 *   delivered again with a later `date_updated` (Close folds quick changes into one event), so repeats are skipped
 *   on (event id, date_updated);
 * - `lead.merged`: `lead_id` is the surviving (destination) lead; `meta.merge_source_lead_id` /
 *   `meta.merge_destination_lead_id` name both. `lead.deleted`: `data` is null, `object_id` / `lead_id` the lead.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

// ---------------------------------------------------------------------------
// Signature

/**
 * How old a signature may be. Close retries for up to 72 hours and (as far as its docs say) signs each delivery when
 * it is sent, but that isn't stated, so the window covers a delivery signed once and retried for 72 hours, plus an
 * hour. Tighten once a live retry has been seen (§5.2).
 */
export const CLOSE_SIGNATURE_WINDOW_SEC = 73 * 3600;
/** A timestamp this far in the future is refused (clock drift allowance). */
const FUTURE_SKEW_SEC = 300;

/**
 * True when `hash` is Close's signature of this body at this timestamp with the hex `keyHex`, and the timestamp is
 * inside the window. Constant-time compare; any malformed input is simply false.
 */
export function verifyCloseSignature(
  keyHex: string,
  rawBody: string,
  hash: string | null | undefined,
  timestamp: string | null | undefined,
  nowMs: number,
): boolean {
  if (!keyHex || !/^[0-9a-f]+$/i.test(keyHex) || keyHex.length % 2) return false;
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return false;
  const t = (timestamp ?? "").trim();
  if (!/^\d{1,12}$/.test(t)) return false;
  const age = Math.floor(nowMs / 1000) - Number(t);
  if (age > CLOSE_SIGNATURE_WINDOW_SEC || age < -FUTURE_SKEW_SEC) return false;
  const expected = createHmac("sha256", Buffer.from(keyHex, "hex")).update(t + rawBody, "utf8").digest();
  return timingSafeEqual(expected, Buffer.from(hash, "hex"));
}

// ---------------------------------------------------------------------------
// Reading an event

export interface CloseEvent {
  eventId: string;
  /** Close's `date_updated` of the event: a later delivery of the same event is a new version. */
  version: string;
  /** `<object_type>.<action>`, e.g. `lead.created`, `activity.meeting.canceled`. */
  type: string;
  objectType: string;
  action: string;
  /** The Close lead it is about (the destination, for a merge). Null for events not about a lead. */
  closeLeadId: string | null;
  /** When it happened in Close (`date_created` of the event). */
  at: string;
  /** For `lead.created`: when the lead was made in Close (the return's time, §4.4). */
  leadCreatedAt: string | null;
  /** For `lead.merged`: the lead merged away and the one it went into. */
  merge: { source: string; destination: string } | null;
}

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : null);
const CLOSE_ID = /^[A-Za-z0-9_]{1,100}$/;
const closeId = (v: unknown): string | null => (typeof v === "string" && CLOSE_ID.test(v.trim()) ? v.trim() : null);
const time = (v: unknown): string | null => {
  if (typeof v !== "string") return null;
  const ms = Date.parse(v);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
};

/** Reads one webhook body. */
export function parseCloseEvent(body: unknown): CloseEvent | { error: string } {
  const e = obj(obj(body)?.event);
  if (!e) return { error: "The body has no event." };
  const eventId = closeId(e.id);
  if (!eventId) return { error: "The event has no id." };
  const objectType = typeof e.object_type === "string" ? e.object_type.trim().slice(0, 60) : "";
  const action = typeof e.action === "string" ? e.action.trim().slice(0, 60) : "";
  if (!objectType || !action) return { error: "The event has no object_type or action." };
  const at = time(e.date_created) ?? time(e.date_updated);
  if (!at) return { error: "The event has no date." };
  // Close's own string, as the dedupe version (crm_engine_inbound_events.version is at most 100 characters).
  const version = typeof e.date_updated === "string" && e.date_updated.trim() ? e.date_updated.trim().slice(0, 100) : at;
  const type = `${objectType}.${action}`;
  const data = obj(e.data);
  const meta = obj(e.meta);
  const leadObject = objectType === "lead";
  const closeLeadId = closeId(e.lead_id) ?? (leadObject ? closeId(e.object_id) : null) ?? (leadObject ? closeId(data?.id) : closeId(data?.lead_id));
  let merge: CloseEvent["merge"] = null;
  if (type === "lead.merged") {
    const source = closeId(meta?.merge_source_lead_id);
    const destination = closeId(meta?.merge_destination_lead_id) ?? closeLeadId;
    if (!source || !destination) return { error: "The merge event doesn't name both leads." };
    merge = { source, destination };
  }
  return {
    eventId,
    version,
    type,
    objectType,
    action,
    closeLeadId,
    at,
    leadCreatedAt: type === "lead.created" ? time(data?.date_created) ?? at : null,
    merge,
  };
}

/**
 * What an event does (§5.2):
 * - `instant`: lead.created, contact.created and every activity.meeting.* event: read the lead from Close now, save
 *   it, and evaluate it straight away (a new lead is on Urgent within seconds);
 * - `merge` / `delete`: re-point or close the lead's crm_close_leads row; a CRM lead left with no Close lead is gone;
 * - `refresh`: anything else about a lead: read again by the minute sync, up to 50 a minute;
 * - `ignore`: not about a lead.
 */
export type CloseAction = "instant" | "merge" | "delete" | "refresh" | "ignore";

export function actionFor(event: CloseEvent): CloseAction {
  if (event.type === "lead.merged") return "merge";
  if (event.type === "lead.deleted") return "delete";
  if (!event.closeLeadId) return "ignore";
  if (event.type === "lead.created" || event.type === "contact.created" || event.objectType === "activity.meeting") return "instant";
  return "refresh";
}

// ---------------------------------------------------------------------------
// Merges and deletes

/** A crm_close_leads row: which CRM lead a Close lead is, and whether Close still has it. */
export interface CloseLink {
  close_id: string;
  lead_id: string;
  deleted: boolean;
}

/**
 * What a merge or delete changes, given the rows of every CRM lead involved:
 * - merge: the merged-away Close lead now belongs to the destination's CRM lead (when the destination is known; the
 *   row keeps the CRM lead it came from in `merged_from_lead_id`) and is marked deleted (Close no longer has it);
 * - delete: the Close lead is marked deleted.
 * `gone`: CRM leads that had Close leads and now have none left (the engine takes them off every list). `touched`:
 * every CRM lead involved, to evaluate again.
 */
export function planLinkChange(
  event: Pick<CloseEvent, "type" | "closeLeadId" | "merge">,
  links: readonly CloseLink[],
): { closeId: string; repointTo: string | null; touched: string[]; gone: string[] } | null {
  const closeIdGone = event.type === "lead.merged" ? event.merge?.source : event.closeLeadId;
  if (!closeIdGone) return null;
  const row = links.find((l) => l.close_id === closeIdGone);
  const destination = event.type === "lead.merged" ? links.find((l) => l.close_id === event.merge!.destination) : undefined;
  const repointTo = destination && destination.lead_id !== row?.lead_id ? destination.lead_id : null;
  const after = links.map((l) => (l.close_id === closeIdGone ? { ...l, lead_id: repointTo ?? l.lead_id, deleted: true } : l));
  const touched = [...new Set([row?.lead_id, destination?.lead_id].filter((x): x is string => !!x))];
  // Every lead in `touched` had a Close lead before; none left (or only deleted ones) is gone.
  const gone = touched.filter((lead) => after.filter((l) => l.lead_id === lead).every((l) => l.deleted));
  return { closeId: closeIdGone, repointTo, touched, gone };
}

// ---------------------------------------------------------------------------
// The request

export interface ReceiveDeps {
  /** CLOSE_WEBHOOK_SECRET (hex), or undefined when the webhook isn't set up. */
  secret: string | undefined;
  now: number;
  /** False while CLOSE_SYNC is off: a signed event is checked and answered, never saved. */
  enabled: boolean;
  /** Notes the event as handled; false when it already was (a repeat). */
  claim(event: CloseEvent): Promise<boolean>;
  /** Marks a lead to be read again by the minute sync. */
  markRefresh(event: CloseEvent): Promise<void>;
  /** The work after the answer (instant read, merge, delete). Runs in the background (waitUntil). */
  work(event: CloseEvent, action: CloseAction): Promise<void>;
}

export interface Received {
  status: number;
  body: Record<string, unknown>;
  /** Started after the checks; the caller keeps the function alive until it ends. */
  background: Promise<void> | null;
}

/** Far more than any Close event needs. */
const MAX_BODY_CHARS = 1024 * 1024;

/** Checks, dedupes and answers one delivery; the slow work is handed back as `background`. */
export async function receiveCloseWebhook(raw: string, headers: Headers, deps: ReceiveDeps): Promise<Received> {
  const answer = (status: number, body: Record<string, unknown>): Received => ({ status, body, background: null });
  if (!deps.secret) return answer(503, { error: { code: "not_configured", message: "The Close webhook isn't set up on this server yet." } });
  if (raw.length > MAX_BODY_CHARS) return answer(413, { error: { code: "too_large", message: "The event is too large." } });
  if (!verifyCloseSignature(deps.secret, raw, headers.get("close-sig-hash"), headers.get("close-sig-timestamp"), deps.now)) {
    return answer(401, { error: { code: "bad_signature", message: "The signature is missing, wrong or too old." } });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return answer(422, { error: { code: "invalid_event", message: "The event is not valid JSON." } });
  }
  const event = parseCloseEvent(body);
  if ("error" in event) return answer(422, { error: { code: "invalid_event", message: event.error } });
  const action = actionFor(event);
  if (action === "ignore") return answer(200, { ok: true, ignored: event.type });
  if (!deps.enabled) return answer(200, { ok: true, off: true });
  if (!(await deps.claim(event))) return answer(200, { ok: true, duplicate: true });
  if (action === "refresh") {
    await deps.markRefresh(event);
    return answer(200, { ok: true, refresh: true });
  }
  const background = deps.work(event, action).catch((err) => {
    console.error("[close-webhook]", event.type, event.eventId, "failed", (err as Error)?.message);
  });
  return { status: 200, body: { ok: true, [action]: true }, background };
}

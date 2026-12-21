/**
 * POST /api/dialer/call — click-to-call: ask GoFunnel to call one lead for the
 * signed-in person's dialer agent. The call itself rings in the agent's
 * GoFunnel dialer frame on the lead page.
 *
 * Body: `{ phone, firstName?, lastName?, email?, leadId? }`.
 * Answers:
 * - `{ status: "dialing", ... }` — the agent's dialer frame is already open: it rings there.
 * - `{ status: "open_dialer", embedUrl, openUrl, ... }` — load `embedUrl` in the frame
 *   (works once, for 60 seconds). `embedUrl` is null until this website is on the
 *   dialer's allowed list (Settings → Developers → Websites).
 * - 409 `{ error: { code, message, about } }` passed through from GoFunnel:
 *   `about: "number"` = skip this number, `about: "agent"` = wait / fix, never skip.
 *
 * Every call is sent with `test: testCallsOn()`: in test mode every check runs
 * but no phone rings.
 */

import { createHash } from "node:crypto";
import { requireDialerAgent, requireUser } from "../../server/auth.js";
import { gofunnelRest, testCallsOn } from "../../server/gofunnel.js";
import { fail, handle, HttpError, json, readJson } from "../../server/http.js";

interface CallRequest {
  phone: unknown;
  firstName: unknown;
  lastName: unknown;
  email: unknown;
  leadId: unknown;
  /** One per call attempt, from the browser; the same on a retry after a lost answer. */
  idempotencyKey: unknown;
}

interface GofunnelCallAnswer {
  status?: "dialing" | "open_dialer";
  agent_id?: string;
  phone?: string;
  open_url?: string | null;
  embed_url?: string | null;
  request_id?: string;
  error?: { code: string; message: string; about?: string };
}

/** A US number as GoFunnel wants it: 10 digits, no +1. Null when it isn't one. */
function usPhone10(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let digits = input.replace(/\D+/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  return digits.length === 10 ? digits : null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The browser's key, tied to this person: GoFunnel replays the first answer
 * for a key it has seen, so a key copied from someone else must never match
 * theirs (the answer holds a sign-in link for their dialer).
 */
function scopedKey(userId: string, clientKey: string): string {
  const h = createHash("sha256").update(`${userId}:${clientKey.toLowerCase()}`).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

function text(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : undefined;
}

export const POST = handle(async (request) => {
  const user = await requireUser(request);
  const agent = requireDialerAgent(user);
  const body = await readJson<CallRequest>(request);

  const phone = usPhone10(body.phone);
  if (!phone) {
    throw new HttpError(
      400,
      "invalid_phone",
      "The dialer can only call 10-digit US numbers, and this lead's number isn't one.",
      "number",
    );
  }
  const leadId = text(body.leadId, 64);
  let idempotencyKey: string | undefined;
  if (body.idempotencyKey !== undefined && body.idempotencyKey !== null) {
    if (typeof body.idempotencyKey !== "string" || !UUID.test(body.idempotencyKey)) {
      throw new HttpError(400, "invalid_request", "The call request was malformed. Reload the page and dial again.");
    }
    idempotencyKey = scopedKey(user.userId, body.idempotencyKey);
  }

  const { status, body: answer } = await gofunnelRest<GofunnelCallAnswer>("POST", "/calls", {
    agent,
    phone,
    firstName: text(body.firstName, 80),
    lastName: text(body.lastName, 80),
    email: text(body.email, 200),
    data: leadId ? { "CRM lead id": leadId } : undefined,
    test: testCallsOn(),
  }, { idempotencyKey });

  if (answer.error) return fail(status, answer.error.code, answer.error.message, answer.error.about);
  if ((status !== 200 && status !== 202) || !answer.status) {
    console.error("[dialer/call] unexpected answer", status);
    return fail(502, "dialer_error", "The dialer sent an answer we could not read. Try again.");
  }
  return json({
    status: answer.status,
    embedUrl: answer.embed_url ?? null,
    openUrl: answer.open_url ?? null,
    requestId: answer.request_id ?? null,
    test: testCallsOn(),
  });
});

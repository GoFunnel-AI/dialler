/**
 * The only place that talks to GoFunnel. Server-side only: the API key acts
 * for every agent in the workspace, so it must never reach a browser.
 *
 * - `gofunnelRest` calls the public dialer REST API (/api/v1/dialer/...).
 *   Docs: https://app.gofunnel.ai/docs/dialer-api (Click-to-call, Auto-dial in your app).
 * - `gofunnelTool` calls a tool on the dialer MCP endpoint (/api/mcp/dialer).
 *   The call stats (dials, connects, connect rate) live only there, in `report`.
 */

import { randomUUID } from "node:crypto";
import { env, HttpError } from "./http.js";

/** Give up on a GoFunnel request after this long (the dialer's slowest report finishes in ~90 s; our report endpoint stops waiting at 50 s). */
const REQUEST_TIMEOUT_MS = 55_000;

function networkError(err: unknown, what: string): HttpError {
  if ((err as Error)?.name === "TimeoutError" || (err as Error)?.name === "AbortError") {
    console.error("[gofunnel] timed out", what);
    return new HttpError(504, "dialer_timeout", "The dialer took too long to answer. Try again in a minute.");
  }
  console.error("[gofunnel] network error", what, (err as Error)?.message);
  return new HttpError(502, "dialer_unreachable", "Could not reach the dialer. Try again in a moment.");
}

/**
 * Which key a request uses. `engine` is the list engine's own key (GOFUNNEL_ENGINE_API_KEY, plan §1): GoFunnel
 * counts requests and writes per key, so the engine's sends never eat the click-to-call and sync budget.
 */
export type GofunnelKey = "main" | "engine";
const KEY_ENV: Record<GofunnelKey, string> = { main: "GOFUNNEL_API_KEY", engine: "GOFUNNEL_ENGINE_API_KEY" };

function config(which: GofunnelKey = "main") {
  const keyEnv = KEY_ENV[which];
  const key = env(keyEnv);
  if (!key) {
    console.error(`[gofunnel] ${keyEnv} is not set on this server`);
    throw new HttpError(503, "dialer_not_configured", "The dialer isn't connected yet. Ask an admin.");
  }
  return { key, base: (env("GOFUNNEL_BASE_URL") ?? "https://app.gofunnel.ai").replace(/\/$/, "") };
}

/** True when click-to-call should send `test: true` (every check runs, no phone rings). */
export function testCallsOn(): boolean {
  return env("GOFUNNEL_TEST_CALLS") !== "0";
}

export interface GofunnelAnswer<T> {
  status: number;
  /** The parsed JSON body (success shape, or `{ error: { code, message, about } }`). */
  body: T;
  /** The Retry-After header in seconds (on 409 "still running" and 429), or null. */
  retryAfter?: number | null;
}

/** Retry-After as seconds: a number, or an HTTP date. */
export function retryAfterSeconds(header: string | null, now = Date.now()): number | null {
  if (!header) return null;
  const n = Number(header);
  if (Number.isFinite(n) && n >= 0) return n;
  const at = Date.parse(header);
  return Number.isFinite(at) ? Math.max(0, Math.ceil((at - now) / 1000)) : null;
}

/**
 * One REST call. Writes (POST) send an Idempotency-Key: the caller's, when it
 * retries a request whose answer it never got, else a fresh one. Returns the status
 * and body as GoFunnel sent them, so callers can branch on 200 / 202 / 409.
 * Any non-2xx answer has `body.error` ({ code, message, about? }). Network
 * failures, 5xx and a refused key (401) become an HttpError 502.
 */
export async function gofunnelRest<T = unknown>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
  options: { idempotencyKey?: string; key?: GofunnelKey; timeoutMs?: number } = {},
): Promise<GofunnelAnswer<T>> {
  const { key, base } = config(options.key);
  const headers: Record<string, string> = { Authorization: `Bearer ${key}`, Accept: "application/json" };
  if (method === "POST") {
    headers["Content-Type"] = "application/json";
    headers["Idempotency-Key"] = options.idempotencyKey ?? randomUUID();
  }
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1/dialer${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw networkError(err, path);
  }
  const parsed = (await res.json().catch(() => ({}))) as T & { error?: { code?: string; message?: string; about?: string } };
  if (res.status >= 500) {
    console.error("[gofunnel] server error", path, res.status);
    throw new HttpError(502, "dialer_error", "The dialer had a problem. Try again in a moment.");
  }
  if (res.status === 401) {
    console.error("[gofunnel] key refused (check GOFUNNEL_API_KEY)", path, parsed.error?.code);
    throw new HttpError(502, "dialer_key_refused", "The dialer isn't accepting this CRM's connection. Ask an admin.");
  }
  if (res.status >= 300 && !parsed.error) {
    // Every GoFunnel error carries { error: { code, message } }; give one to a body that didn't.
    (parsed as { error?: unknown }).error = {
      code: res.status === 429 ? "rate_limited" : "dialer_error",
      message: res.status === 429 ? "The dialer is busy. Try again in a minute." : `The dialer answered ${res.status}.`,
    };
  }
  return { status: res.status, body: parsed, retryAfter: retryAfterSeconds(res.headers.get("retry-after")) };
}

/**
 * One tool on the dialer MCP endpoint. Returns the tool's JSON answer.
 * A refusal (isError) becomes an HttpError 409 carrying the dialer's own words.
 * `options.key` picks the key, as for `gofunnelRest` (the engine setup script uses `engine`).
 */
export async function gofunnelTool<T = unknown>(
  name: string,
  args: Record<string, unknown>,
  options: { key?: GofunnelKey } = {},
): Promise<T> {
  const { key, base } = config(options.key);
  let res: Response;
  try {
    res = await fetch(`${base}/api/mcp/dialer`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: randomUUID(), method: "tools/call", params: { name, arguments: args } }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw networkError(err, `mcp:${name}`);
  }
  const rpc = (await res.json().catch(() => null)) as {
    result?: { content?: { type: string; text: string }[]; isError?: boolean };
    error?: { code: number; message: string };
  } | null;
  if (!res.ok || !rpc || rpc.error) {
    console.error("[gofunnel] mcp error", name, res.status, rpc?.error?.message);
    throw new HttpError(502, "dialer_error", rpc?.error?.message ?? "The dialer had a problem. Try again in a moment.");
  }
  const text = rpc.result?.content?.find((c) => c.type === "text")?.text ?? "";
  if (rpc.result?.isError) throw new HttpError(409, "dialer_refused", text || "The dialer turned this down.");
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(502, "dialer_error", "The dialer sent an answer we could not read.");
  }
}

/**
 * A fresh link to a call's recording (GoFunnel answers
 * GET /calls/{id}/recording with a 302 to a link that works for about an
 * hour), or null while the dialer has no saved recording for the call.
 */
export async function gofunnelRecordingUrl(callId: string): Promise<string | null> {
  const { key, base } = config();
  const path = `/calls/${encodeURIComponent(callId)}/recording`;
  let res: Response;
  try {
    res = await fetch(`${base}/api/v1/dialer${path}`, {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      redirect: "manual",
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw networkError(err, path);
  }
  const location = res.headers.get("location");
  if (res.status >= 300 && res.status < 400 && location?.startsWith("https://")) return location;
  if (res.status === 404) return null;
  if (res.status === 401) {
    console.error("[gofunnel] key refused (check GOFUNNEL_API_KEY)", path);
    throw new HttpError(502, "dialer_key_refused", "The dialer isn't accepting this CRM's connection. Ask an admin.");
  }
  if (res.status === 429) throw new HttpError(429, "rate_limited", "The dialer is busy. Try again in a minute.");
  console.error("[gofunnel] recording answer", path, res.status);
  throw new HttpError(502, "dialer_error", "The dialer had a problem. Try again in a moment.");
}

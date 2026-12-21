/**
 * Run: node --import tsx --test server/reportEndpoint.test.ts
 *
 * `GET /api/dialer/report` with every outside call stubbed (no network):
 * Supabase signs in a fake setter, the dialer's `report` tool answers at once,
 * and its agent directory (`/agents`) never answers. Kept out of `api/` on
 * purpose: Vercel deploys every file there as a function.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_URL = "https://supabase.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "test-publishable";
process.env.GOFUNNEL_API_KEY = "test-gofunnel";
process.env.GOFUNNEL_BASE_URL = "https://gofunnel.test";

const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
let directoryAsks = 0;

globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith("https://supabase.test/auth/v1/user")) {
    return json({ id: "u-1", aud: "authenticated", email: "dana.ortiz@licenseandscale.com", email_confirmed_at: "2026-12-01T00:00:00Z" });
  }
  if (url.startsWith("https://supabase.test/rest/v1/profiles")) {
    return json([{ display_name: "Dana Ortiz", role: "setter", dialer_agent: "agent-dana" }]);
  }
  if (url === "https://gofunnel.test/api/mcp/dialer") {
    const view = JSON.parse(String(init?.body)).params.arguments.view;
    const answer =
      view === "overview"
        ? { headline: { dials: 3 } }
        : { rows: [{ dialerUserId: "agent-dana", name: "Dana Ortiz", agentDials: 3 }] };
    return json({ jsonrpc: "2.0", id: 1, result: { content: [{ type: "text", text: JSON.stringify(answer) }] } });
  }
  if (url.startsWith("https://gofunnel.test/api/v1/dialer/agents")) {
    directoryAsks += 1;
    // Never answers; gives up only when the caller's own timeout aborts it.
    return new Promise<Response>((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
    });
  }
  throw new Error(`unexpected fetch in test: ${url}`);
}) as typeof fetch;

const { GET } = await import("../api/dialer/report");
const ask = () =>
  GET(new Request("http://crm.test/api/dialer/report?range=today", { headers: { Authorization: "Bearer test-token" } }));

test("a directory that never answers leaves `me` without a number, and doesn't hold up the report", { timeout: 20_000 }, async () => {
  const started = Date.now();
  const res = await ask();
  const body = await res.json();
  assert.equal(res.status, 200);
  assert.equal(body.headline.dials, 3);
  assert.equal(body.me.dials, "not_observed");
  assert.match(body.me.why, /too long/);
  assert.ok(Date.now() - started < 15_000, `took ${Date.now() - started} ms`);
  assert.equal(directoryAsks, 1);
});

test("a failed directory read is kept for a minute: the next poll doesn't ask the dialer again", async () => {
  const res = await ask();
  const body = await res.json();
  assert.equal(body.me.dials, "not_observed");
  assert.equal(directoryAsks, 1);
});

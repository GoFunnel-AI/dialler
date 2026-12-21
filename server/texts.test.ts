/**
 * Run: node --import tsx --test server/texts.test.ts
 *
 * Sending a text to a lead. The dialer, the database and Supabase are all
 * stood in for: nothing here reaches the real texts API.
 */

import { test } from "node:test";
import assert from "node:assert/strict";

process.env.SUPABASE_URL = "https://supabase.test";
process.env.SUPABASE_PUBLISHABLE_KEY = "test-publishable";
process.env.GOFUNNEL_API_KEY = "test-gofunnel";
process.env.GOFUNNEL_BASE_URL = "https://gofunnel.test";
delete process.env.CRM_DATABASE_URL;
delete process.env.CRM_TEXTS_ENABLED;

const fetched: string[] = [];
globalThis.fetch = (async (input: string | URL | Request) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  fetched.push(url);
  const json = (body: unknown) => new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
  if (url.startsWith("https://supabase.test/auth/v1/user")) {
    return json({ id: "u-1", aud: "authenticated", email: "dana.ortiz@licenseandscale.com", email_confirmed_at: "2026-12-01T00:00:00Z" });
  }
  if (url.startsWith("https://supabase.test/rest/v1/profiles")) {
    return json([{ display_name: "Dana Ortiz", role: "setter", dialer_agent: null }]);
  }
  throw new Error(`unexpected fetch ${url}`);
}) as typeof fetch;

const { sendLeadText, textingOn, TEXTING_OFF_MESSAGE, MAX_TEXT_CHARS } = await import("./texts.js");
const { HttpError } = await import("./http.js");
const { POST, GET } = await import("../api/texts.js");
type TextDeps = import("./texts.js").TextDeps;
type Activity = import("../src/types.js").Activity;
type Lead = import("../src/types.js").Lead;
type Contact = import("../src/types.js").Contact;

const user = { userId: "u-1", email: "dana.ortiz@licenseandscale.com", displayName: "Dana Ortiz", role: "setter" as const, dialerAgent: null };
const KEY = "5b1f7f3c-2a4e-4c1d-9e8f-0a1b2c3d4e5f";
const lead = { id: "lead-1", name: "Marcus Hale" } as Lead;
const contact: Contact = { id: "contact-1", leadId: "lead-1", name: "Marcus Hale", email: "marcus@haleroofing.com", phone: "(310) 555-0142", title: "Owner" };
const good = { leadId: "lead-1", contactId: "contact-1", body: "  Hey Marcus, Dana here.  ", idempotencyKey: KEY };

/** Stand-ins that record every send and save. */
function fakes(over: Partial<TextDeps> = {}) {
  const sent: { text: { to: string; body: string }; key: string }[] = [];
  const saved: Activity[] = [];
  const deps: TextDeps = {
    enabled: () => true,
    lead: async (id) => (id === lead.id ? lead : undefined),
    contact: async (id) => (id === contact.id ? contact : undefined),
    send: async (text, key) => {
      sent.push({ text, key });
      return { status: 201, body: { data: { id: "9d0c", direction: "outbound", body: text.body, occurred_at: "2026-12-22T15:00:00.000Z" } } };
    },
    save: async (activity) => {
      saved.push(activity);
    },
    ...over,
  };
  return { deps, sent, saved };
}

async function refusal(promise: Promise<unknown>): Promise<InstanceType<typeof HttpError>> {
  try {
    await promise;
  } catch (err) {
    assert.ok(err instanceof HttpError, `expected an HttpError, got ${String(err)}`);
    return err;
  }
  assert.fail("expected a refusal");
}

test("the switch is on only for exactly 1", () => {
  for (const value of [undefined, "", "0", "true", "yes", " 1", "1 ", "01"]) {
    if (value === undefined) delete process.env.CRM_TEXTS_ENABLED;
    else process.env.CRM_TEXTS_ENABLED = value;
    assert.equal(textingOn(), false, `CRM_TEXTS_ENABLED=${JSON.stringify(value)}`);
  }
  process.env.CRM_TEXTS_ENABLED = "1";
  assert.equal(textingOn(), true);
  delete process.env.CRM_TEXTS_ENABLED;
});

test("off: refused before anything is read, nothing sent, nothing logged", async () => {
  let reads = 0;
  const { deps, sent, saved } = fakes({
    enabled: () => false,
    lead: async () => {
      reads += 1;
      return lead;
    },
    contact: async () => {
      reads += 1;
      return contact;
    },
  });
  const err = await refusal(sendLeadText(user, good, deps));
  assert.equal(err.status, 403);
  assert.equal(err.code, "texting_off");
  assert.equal(err.message, TEXTING_OFF_MESSAGE);
  assert.equal(err.message, "Texting isn't switched on yet. Ask an admin.");
  // Even a request that is wrong in every other way gets the off answer.
  assert.equal((await refusal(sendLeadText(user, {}, deps))).code, "texting_off");
  assert.equal(reads, 0);
  assert.deepEqual(sent, []);
  assert.deepEqual(saved, []);
});

test("the words: empty, blank and too long are refused, nothing sent", async () => {
  const { deps, sent, saved } = fakes();
  assert.equal((await refusal(sendLeadText(user, { ...good, body: "" }, deps))).code, "empty_text");
  assert.equal((await refusal(sendLeadText(user, { ...good, body: "   \n " }, deps))).code, "empty_text");
  assert.equal((await refusal(sendLeadText(user, { ...good, body: 42 }, deps))).code, "empty_text");
  const long = await refusal(sendLeadText(user, { ...good, body: "x".repeat(MAX_TEXT_CHARS + 1) }, deps));
  assert.equal(long.code, "text_too_long");
  assert.match(long.message, /at most 1600 characters/);
  assert.deepEqual(sent, []);
  assert.deepEqual(saved, []);
  // Exactly at the limit is fine.
  await sendLeadText(user, { ...good, body: "x".repeat(MAX_TEXT_CHARS) }, deps);
  assert.equal(sent.length, 1);
});

test("a missing lead or contact, or a bad key, is refused, nothing sent", async () => {
  const { deps, sent } = fakes();
  assert.equal((await refusal(sendLeadText(user, { ...good, leadId: undefined }, deps))).status, 400);
  assert.equal((await refusal(sendLeadText(user, { ...good, contactId: "" }, deps))).status, 400);
  assert.equal((await refusal(sendLeadText(user, { ...good, idempotencyKey: "not-a-uuid" }, deps))).status, 400);
  assert.equal((await refusal(sendLeadText(user, { ...good, idempotencyKey: undefined }, deps))).status, 400);
  assert.equal((await refusal(sendLeadText(user, { ...good, leadId: "lead-gone" }, deps))).code, "lead_not_found");
  assert.equal((await refusal(sendLeadText(user, { ...good, contactId: "contact-gone" }, deps))).code, "contact_not_found");
  assert.deepEqual(sent, []);
});

test("a contact from another lead is refused", async () => {
  const { deps, sent } = fakes({ contact: async () => ({ ...contact, leadId: "lead-2" }) });
  assert.equal((await refusal(sendLeadText(user, good, deps))).code, "contact_not_found");
  assert.deepEqual(sent, []);
});

test("Do Not Call lead: refused, nothing sent, nothing logged", async () => {
  const { deps, sent, saved } = fakes({ lead: async () => ({ ...lead, dnc: true }) });
  const err = await refusal(sendLeadText(user, good, deps));
  assert.equal(err.status, 409);
  assert.equal(err.code, "do_not_call");
  assert.deepEqual(sent, []);
  assert.deepEqual(saved, []);
});

test("the phone must be a 10-digit US number", async () => {
  for (const phone of ["555-0142", "+44 20 7946 0958", "", "2-310-555-0142"]) {
    const { deps, sent } = fakes({ contact: async () => ({ ...contact, phone }) });
    assert.equal((await refusal(sendLeadText(user, good, deps))).code, "invalid_phone", phone);
    assert.deepEqual(sent, []);
  }
  const { deps, sent } = fakes({ contact: async () => ({ ...contact, phone: "+1 310 555 0142" }) });
  await sendLeadText(user, good, deps);
  assert.equal(sent[0]?.text.to, "+13105550142");
});

test("on: sends once and logs gf-text-<id> as the sender", async () => {
  const { deps, sent, saved } = fakes();
  const activity = await sendLeadText(user, good, deps);
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0]!.text, { to: "+13105550142", body: "Hey Marcus, Dana here." });
  // The browser's key is tied to the sender, never sent as-is.
  assert.notEqual(sent[0]!.key, KEY);
  assert.match(sent[0]!.key, /^[0-9a-f-]{36}$/);
  assert.deepEqual(saved, [activity]);
  assert.deepEqual(activity, {
    id: "gf-text-9d0c",
    leadId: "lead-1",
    contactId: "contact-1",
    kind: "sms",
    at: "2026-12-22T15:00:00.000Z",
    user: "Dana Ortiz",
    direction: "outbound",
    body: "Hey Marcus, Dana here.",
  });
  // The same browser key gives the same dialer key (a retry is replayed, not resent).
  await sendLeadText(user, good, deps);
  assert.equal(sent[1]!.key, sent[0]!.key);
});

test("the first-dial text is marked auto", async () => {
  const { deps, saved } = fakes();
  await sendLeadText(user, { ...good, auto: true }, deps);
  assert.equal(saved[0]?.auto, true);
  await sendLeadText(user, { ...good, auto: "yes" }, deps);
  assert.equal(saved[1]?.auto, undefined);
});

test("the dialer's refusal is passed on and nothing is logged", async () => {
  const { deps, saved } = fakes({
    send: async () => ({ status: 409, body: { error: { code: "conflict", message: "This number is on the Do Not Call list." } } }),
  });
  const err = await refusal(sendLeadText(user, good, deps));
  assert.equal(err.status, 409);
  assert.equal(err.message, "This number is on the Do Not Call list.");
  assert.deepEqual(saved, []);
});

test("dialer actions off for the workspace reads as not set up", async () => {
  const { deps, saved } = fakes({
    send: async () => ({ status: 404, body: { error: { code: "not_found", message: "Dialer API actions are not enabled for this workspace." } } }),
  });
  const err = await refusal(sendLeadText(user, good, deps));
  assert.equal(err.code, "texting_not_set_up");
  assert.deepEqual(saved, []);
});

test("an answer without a text id is not logged", async () => {
  const { deps, saved } = fakes({ send: async () => ({ status: 201, body: {} }) });
  assert.equal((await refusal(sendLeadText(user, good, deps))).status, 502);
  assert.deepEqual(saved, []);
});

test("sent but the log failed: says so", async () => {
  const { deps } = fakes({
    save: async () => {
      throw new Error("db down");
    },
  });
  const err = await refusal(sendLeadText(user, good, deps));
  assert.equal(err.code, "text_sent_not_logged");
});

test("POST /api/texts while off: 403 with the off message, the dialer and database never reached", async () => {
  fetched.length = 0;
  const res = await POST(
    new Request("https://crm.test/api/texts", {
      method: "POST",
      headers: { authorization: "Bearer token-1", "content-type": "application/json" },
      body: JSON.stringify(good),
    }),
  );
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: { code: "texting_off", message: TEXTING_OFF_MESSAGE } });
  // Only the sign-in check ran (no CRM_DATABASE_URL here: a database read would have been a 503).
  assert.ok(fetched.every((url) => url.startsWith("https://supabase.test/")), fetched.join(", "));
});

test("POST /api/texts signed out: 401, nothing else runs", async () => {
  fetched.length = 0;
  const res = await POST(new Request("https://crm.test/api/texts", { method: "POST", body: JSON.stringify(good) }));
  assert.equal(res.status, 401);
  assert.deepEqual(fetched, []);
});

test("GET /api/texts says whether texting is on", async () => {
  const get = () => GET(new Request("https://crm.test/api/texts", { headers: { authorization: "Bearer token-1" } }));
  assert.deepEqual(await (await get()).json(), { enabled: false });
  process.env.CRM_TEXTS_ENABLED = "1";
  assert.deepEqual(await (await get()).json(), { enabled: true });
  delete process.env.CRM_TEXTS_ENABLED;
});

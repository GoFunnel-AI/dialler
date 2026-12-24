/** Run: npx tsx --test src/lib/callable.test.ts */

import { test } from "node:test";
import assert from "node:assert/strict";
import { callableReason, nanpPhone10, national10, uncallableText } from "./callable.js";
import { dialablePhone } from "../../server/pushStopsPlan.js";
import { usPhone10 } from "../../server/inputs.js";

const code = (phone: string | null | undefined, lead?: { dnc?: boolean }) => callableReason(phone, lead)?.code ?? null;

test("US and Canadian numbers can be dialed, however they're written", () => {
  for (const phone of ["(212) 555-0130", "+1 212 555 0131", "12125550132", "212.555.0133", "+1 (416) 555-0123", "613-555-0150"]) {
    assert.equal(callableReason(phone), null, phone);
  }
  assert.equal(callableReason("(212) 555-0130", { dnc: false }), null);
});

test("each reason the dialer refuses a number", () => {
  const cases: [string, string][] = [
    ["", "no_phone"],
    ["   ", "no_phone"],
    ["555-0100", "not_a_number"],
    ["212555013", "not_a_number"],
    ["+44 20 7946 0958", "outside_region"],
    ["0044 20 7946 0958", "outside_region"],
    ["+20 1030903374", "outside_region"],
    ["+49 30 123456", "outside_region"],
    ["(876) 555-0100", "outside_region"],
    ["+1 767 245 0100", "outside_region"],
    ["(123) 555-0100", "outside_region"],
    ["(900) 555-0100", "premium"],
    ["(212) 976-0100", "premium"],
    ["(800) 555-0100", "toll_free"],
    ["1-888-555-0100", "toll_free"],
    ["(787) 555-0100", "us_territory"],
    ["(671) 555-0100", "us_territory"],
    ["(400) 555-0100", "not_a_real_number"],
    ["(212) 123-4567", "not_a_real_number"],
  ];
  for (const [phone, want] of cases) assert.equal(code(phone), want, phone);
});

test("Do Not Call comes before the number, as in the dialer; no phone comes before both", () => {
  assert.equal(code("(212) 555-0130", { dnc: true }), "do_not_call");
  assert.equal(code("+44 20 7946 0958", { dnc: true }), "do_not_call");
  assert.equal(code("", { dnc: true }), "no_phone");
});

test("the words name the place and never a vendor", () => {
  assert.equal(uncallableText(callableReason("+44 20 7946 0958")!), "Can't be dialed: number outside the US and Canada");
  assert.equal(
    uncallableText(callableReason("(767) 555-0100")!),
    "Can't be dialed: number in Dominica, outside the US and Canada",
  );
  assert.match(callableReason("(787) 555-0100")!.message, /Puerto Rico/);
  for (const phone of ["+44 20 7946 0958", "(800) 555-0100", "(787) 555-0100", "(400) 555-0100", "(900) 555-0100", "555"]) {
    const r = callableReason(phone)!;
    assert.doesNotMatch(`${r.label} ${r.message}`, /vici|talkmetrics|sipnex|carrier/i, phone);
  }
});

// The server's two phone rules now come from callable.ts. Same answers as the
// code they replaced, on every shape.
const oldUsPhone10 = (input: unknown) => {
  if (typeof input !== "string") return null;
  let digits = input.replace(/\D+/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  return digits.length === 10 ? digits : null;
};
const oldDialablePhone = (raw: string | null | undefined) => {
  let digits = (raw ?? "").replace(/\D+/g, "");
  if (digits.length === 11 && digits.startsWith("1")) digits = digits.slice(1);
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(digits) ? digits : null;
};

test("the server's phone rules answer exactly as before", () => {
  const samples: unknown[] = [
    "(212) 555-0130", "+1 212 555 0131", "12125550132", "22125550132", "(123) 555-0100", "(212) 123-4567",
    "+44 20 7946 0958", "555-0100", "", "   ", "(800) 555-0100", "+1 (876) 555-0100", "1 1 2125550100",
    null, undefined, 2125550130, {},
  ];
  for (const s of samples) {
    assert.equal(usPhone10(s), oldUsPhone10(s), String(s));
    assert.equal(national10(s), oldUsPhone10(s), String(s));
    if (typeof s === "string" || s == null) {
      assert.equal(dialablePhone(s as string | null | undefined), oldDialablePhone(s as string | null | undefined), String(s));
      assert.equal(nanpPhone10(s), oldDialablePhone(s as string | null | undefined), String(s));
    }
  }
});

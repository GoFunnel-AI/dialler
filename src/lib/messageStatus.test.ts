import { test } from "node:test";
import assert from "node:assert/strict";
import { isMessageOpened } from "./messageStatus";
import type { Activity } from "../types";

const act = (a: Partial<Activity>) => ({ id: "a1", leadId: "l1", at: "2026-12-22T15:00:00Z", user: "Raff Talbot", ...a }) as Activity;

test("a sent message is opened only on a record, never by a guess", () => {
  // Ids the old hash marked "opened" (about 6 in 10) are no longer opened.
  const ids = ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "a10"];
  assert.ok(ids.every((id) => !isMessageOpened(act({ id, kind: "email", direction: "outbound" }))));
  assert.ok(ids.every((id) => !isMessageOpened(act({ id, kind: "sms", direction: "outbound" }))));
  assert.equal(isMessageOpened(act({ kind: "email", direction: "outbound", signal: "email-open" })), true);
});

test("a text sent through the dialer is green once the carrier delivered it", () => {
  assert.equal(isMessageOpened(act({ kind: "sms", direction: "outbound", dialer: { textId: "t1", delivery: "delivered" } })), true);
  assert.equal(isMessageOpened(act({ kind: "sms", direction: "outbound", dialer: { textId: "t1", delivery: "failed" } })), false);
  assert.equal(isMessageOpened(act({ kind: "sms", direction: "outbound", dialer: { textId: "t1" } })), false);
});

test("messages from the lead count as opened; calls never do", () => {
  assert.equal(isMessageOpened(act({ kind: "sms", direction: "inbound" })), true);
  assert.equal(isMessageOpened(act({ kind: "call", direction: "outbound" })), false);
});

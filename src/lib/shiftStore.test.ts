/**
 * The running shift outside the Power Dialer page: leaving pauses, nothing
 * resumes by itself, and calling a lead closes the shift unless it is on a call.
 * Run: `npx tsx --test src/lib/shiftStore.test.ts`
 */

import { afterEach, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import {
  attachShiftFrame,
  blockedByShift,
  closeShiftForCall,
  endShift,
  getShift,
  hostShifts,
  onShiftMessage,
  openShift,
  pauseForLeaving,
  sendShiftCommand,
} from "./shiftStore";
import { endSession, getSnapshot, startSession } from "./powerDialerStore";

const campaign = { id: "c1", name: "Fresh leads", status: "active", dialMethod: "RATIO", canShift: true, why: null };
const link = { embedUrl: "https://dialer.test/embed?t=1", campaignId: "c1", expiresIn: 60 };

let sent: string[] = [];
let unhost = () => {};
let detach = () => {};

beforeEach(() => {
  sent = [];
  unhost = hostShifts();
  detach = attachShiftFrame((type) => sent.push(type));
});
afterEach(() => {
  detach();
  unhost();
  endSession();
});

const say = (status: string) => onShiftMessage({ type: "shift_status", status });

test("leaving while ready pauses; coming back sends nothing", () => {
  openShift(link, campaign);
  say("ready");
  pauseForLeaving();
  assert.deepEqual(sent, ["pause"]);
  say("paused");
  pauseForLeaving();
  assert.deepEqual(sent, ["pause"], "already paused: no second pause");
  assert.equal(getShift().running?.pending, null);
});

test("leaving during a call asks for the pause and it stays pending until the save", () => {
  openShift(link, campaign);
  say("on_call");
  pauseForLeaving();
  assert.deepEqual(sent, ["pause"]);
  say("wrap_up");
  assert.equal(getShift().running?.pending, "pause");
  say("paused");
  assert.equal(getShift().running?.pending, null);
});

test("leaving right after Resume takes the Resume back", () => {
  openShift(link, campaign);
  say("paused");
  sendShiftCommand("resume");
  pauseForLeaving();
  assert.deepEqual(sent, ["resume", "pause"]);
});

test("ending: one end_shift, then the summary", () => {
  openShift(link, campaign);
  onShiftMessage({ type: "call_started", phone: "+15125550142", name: "Dana Ortiz" });
  endShift();
  endShift();
  assert.deepEqual(sent, ["end_shift"]);
  assert.equal(getShift().running?.ending, true);
  onShiftMessage({ type: "shift_ended", reason: "ended" });
  assert.equal(getShift().running, null);
  assert.deepEqual(getShift().lastShift, { campaignName: "Fresh leads", calls: 1, outcomes: 0, reason: null });
});

test("a shift blocks sign-out until it ends, and a click-to-call only while on a call", () => {
  assert.equal(blockedByShift("call"), false);
  openShift(link, campaign);
  assert.equal(blockedByShift("sign-out"), true);
  assert.equal(getShift().endFirst, "sign-out");
  say("ready");
  assert.equal(blockedByShift("call"), false);
  say("on_call");
  assert.equal(blockedByShift("call"), true);
  assert.equal(getShift().endFirst, "call");
  say("wrap_up");
  assert.equal(blockedByShift("call"), true);
  onShiftMessage({ type: "shift_ended", reason: "ended" });
  assert.equal(getShift().endFirst, null);
  assert.equal(blockedByShift("sign-out"), false);
});

test("calling a lead during a paused shift ends the shift, then goes ahead", async () => {
  assert.equal(await closeShiftForCall(), true, "no shift: nothing to close");
  openShift(link, campaign);
  say("paused");
  const free = closeShiftForCall();
  await Promise.resolve();
  assert.deepEqual(sent, ["end_shift"]);
  onShiftMessage({ type: "shift_ended", reason: "ended" });
  assert.equal(await free, true);
  assert.equal(getShift().running, null);
});

test("calling a lead while ready pauses first; someone who got through is not dropped", async () => {
  openShift(link, campaign);
  say("ready");
  const free = closeShiftForCall();
  assert.deepEqual(sent, ["pause"]);
  say("on_call");
  assert.equal(await free, false);
  assert.deepEqual(sent, ["pause"], "the shift is not ended");
  assert.equal(getShift().endFirst, "call");
});

test("opening a shift pauses a list being dialed; a second shift can't replace the first", () => {
  startSession({ listTitle: "Leads", listKey: "leads", leadIds: ["a", "b"] });
  openShift(link, campaign);
  assert.equal(getSnapshot()?.paused, true);
  openShift({ ...link, embedUrl: "https://dialer.test/embed?t=2" }, campaign);
  assert.equal(getShift().running?.link.embedUrl, link.embedUrl);
});

test("signed out: the shift is forgotten, and a late link opens nothing", () => {
  openShift(link, campaign);
  unhost();
  assert.equal(getShift().running, null);
  openShift(link, campaign);
  assert.equal(getShift().running, null);
});

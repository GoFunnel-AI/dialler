import { test } from "node:test";
import assert from "node:assert/strict";
import { formatCountdown } from "./format";

test("lock countdown rounds minutes down: never '23h 60m'", () => {
  const H = 3_600_000;
  const M = 60_000;
  assert.equal(formatCountdown(24 * H), "24h 0m");
  assert.equal(formatCountdown(24 * H - 1_000), "23h 59m");
  assert.equal(formatCountdown(23 * H + 59 * M + 50_000), "23h 59m");
  assert.equal(formatCountdown(H), "1h 0m");
});

test("under an hour it reads m:ss, and a passed lock reads 0:00", () => {
  assert.equal(formatCountdown(59 * 60_000 + 59_000), "59:59");
  assert.equal(formatCountdown(65_000), "1:05");
  assert.equal(formatCountdown(-5_000), "0:00");
});

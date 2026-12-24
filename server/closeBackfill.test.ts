/** Run: npx tsx --test server/closeBackfill.test.ts — the Close backfills' cursor and batch sizes. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { batchSize, nextCopyCursor } from "./closeBackfill.js";

const at = (iso: string) => ({ date_updated: iso });

test("batch size: a whole number from 1 to the max, else the default", () => {
  assert.equal(batchSize("50", 25, 100), 50);
  assert.equal(batchSize("500", 25, 100), 100);
  assert.equal(batchSize("0", 25, 100), 25);
  assert.equal(batchSize("abc", 25, 100), 25);
  assert.equal(batchSize(null, 25, 100), 25);
  assert.equal(batchSize("2.5", 25, 100), 25);
});

test("copy cursor: moves to the last change time and skips the leads already read at exactly that time", () => {
  const next = nextCopyCursor({ after: "2026-01-01T00:00:00.000Z", skip: 0 }, [at("2026-01-02T00:00:00Z"), at("2026-01-03T00:00:00Z"), at("2026-01-03T00:00:00Z")], true);
  assert.deepEqual(next, { after: "2026-01-03T00:00:00.000Z", skip: 2, done: false });
});

test("copy cursor: a whole page at one time keeps counting up the skip (never loops)", () => {
  const t = "2026-01-03T00:00:00.000Z";
  assert.deepEqual(nextCopyCursor({ after: t, skip: 200 }, [at(t), at(t)], true), { after: t, skip: 202, done: false });
});

test("copy cursor: the last page (or an empty one) finishes it", () => {
  assert.equal(nextCopyCursor({ after: "2026-01-01T00:00:00.000Z", skip: 0 }, [at("2026-01-02T00:00:00Z")], false).done, true);
  assert.deepEqual(nextCopyCursor({ after: "2026-01-01T00:00:00.000Z", skip: 3 }, [], true), { after: "2026-01-01T00:00:00.000Z", skip: 0, done: true });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { pageButtons, pageCount, pageFrom } from "./paging";

test("the page count covers every row, and an empty list has one page", () => {
  assert.equal(pageCount(0), 1);
  assert.equal(pageCount(50), 1);
  assert.equal(pageCount(51), 2);
  assert.equal(pageCount(12_698), 254);
});

test("a bad or too-high page in the address still shows a real page", () => {
  assert.equal(pageFrom(null, 500), 1);
  assert.equal(pageFrom("abc", 500), 1);
  assert.equal(pageFrom("-2", 500), 1);
  assert.equal(pageFrom("3", 500), 3);
  assert.equal(pageFrom("99", 500), 10);
});

test("the buttons keep the first and last page, with gaps between", () => {
  assert.deepEqual(pageButtons(1, 3), [1, 2, 3]);
  assert.deepEqual(pageButtons(1, 254), [1, 2, 3, 4, 5, null, 254]);
  assert.deepEqual(pageButtons(100, 254), [1, null, 99, 100, 101, null, 254]);
  assert.deepEqual(pageButtons(254, 254), [1, null, 250, 251, 252, 253, 254]);
});

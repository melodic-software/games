import assert from "node:assert/strict";
import test from "node:test";

import { bestOf, equalPart, oneUpTo, withoutGaps } from "./packing.ts";

test("the gaps between parts are taken off before the length is shared", () => {
  assert.equal(withoutGaps(100, 3, 5), 90);
  assert.equal(equalPart(100, 3, 5), 30);
  assert.equal(equalPart(100, 1, 5), 100);
});

test("counting starts at one", () => {
  assert.deepEqual(oneUpTo(3), [1, 2, 3]);
  assert.deepEqual(oneUpTo(0), []);
});

test("the earlier of two equally good candidates wins", () => {
  assert.equal(
    bestOf(["a", "bb", "cc"], (one) => one.length),
    "bb",
  );
});

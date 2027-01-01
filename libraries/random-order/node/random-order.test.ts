import assert from "node:assert/strict";
import { test } from "node:test";

import { inRandomOrder } from "./index.ts";

const draws = 12_000;
const expected = draws / 6;
const deviation = Math.sqrt(draws * (1 / 6) * (5 / 6));
const mostOff = 6 * deviation;

test("One order came up more often than another.", () => {
  const seen = new Map<string, number>();
  for (let draw = 0; draw < draws; draw += 1) {
    const order = inRandomOrder(["a", "b", "c"]).join("");
    seen.set(order, (seen.get(order) ?? 0) + 1);
  }
  assert.deepEqual(new Set(seen.keys()), new Set(["abc", "acb", "bac", "bca", "cab", "cba"]));
  for (const [order, times] of seen) {
    assert.ok(Math.abs(times - expected) < mostOff, `${order} came ${times} times.`);
  }
});

test("Something was lost or doubled, or the list that was given changed.", () => {
  const given = Object.freeze(["a", "b", "b", "c"]);
  const dealt = inRandomOrder(given).toSorted((one, other) => one.localeCompare(other));
  assert.deepEqual(dealt, ["a", "b", "b", "c"]);
  assert.deepEqual(given, ["a", "b", "b", "c"]);
  assert.deepEqual(inRandomOrder([]), []);
});

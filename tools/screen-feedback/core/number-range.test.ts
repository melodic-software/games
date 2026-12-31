import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import { whyNotInRange } from "./number-range.ts";

const decimal = fc
  .tuple(fc.integer({ min: -100_000, max: 100_000 }), fc.constantFrom(1, 10, 100, 1000))
  .map(([whole, parts]) => whole / parts);
const stepSize = fc.constantFrom(0.001, 0.01, 0.1, 0.25, 0.3, 1, 7);

test("every step counts as one, however it was rounded, and the middle of two never does", async () => {
  await fc.assert(
    fc.property(decimal, stepSize, fc.nat(10_000), (min, step, count) => {
      const range = { min, step };
      const added = min + count * step;
      const written = Number(added.toFixed(3));
      return (
        whyNotInRange(range, added) === undefined &&
        whyNotInRange(range, written) === undefined &&
        whyNotInRange(range, min + (count + 0.5) * step) !== undefined
      );
    }),
  );
});

test("what a page leaves out of a range does not limit it", () => {
  assert.equal(whyNotInRange({}, 0.123), undefined);
  assert.equal(whyNotInRange({ max: 5, step: 2 }, 3), undefined);
  assert.equal(whyNotInRange({ max: 5 }, 6)?.allowed, "a number, at most 5");
});

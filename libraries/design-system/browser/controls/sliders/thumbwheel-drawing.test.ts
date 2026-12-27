import assert from "node:assert/strict";
import test from "node:test";

import { isClearOfNeedle } from "./thumbwheel-drawing.ts";

test("The needle of the wheel covered the word that says where it begins.", () => {
  const word = { wide: 40, width: 200, unit: 1 };
  assert.equal(isClearOfNeedle({ ...word, x: 100 }), false);
  assert.equal(isClearOfNeedle({ ...word, x: 85 }), false, "half covered is covered");
  assert.equal(isClearOfNeedle({ ...word, x: 75 }), false, "it would touch the needle");
  assert.equal(isClearOfNeedle({ ...word, x: 74 }), true);
  assert.equal(isClearOfNeedle({ ...word, x: 126 }), true);
  assert.equal(isClearOfNeedle({ ...word, x: 74, unit: 2 }), false, "large letters need more");
});

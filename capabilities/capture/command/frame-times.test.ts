import assert from "node:assert/strict";
import { test } from "node:test";

import { summarizeFrames } from "./frame-times.ts";

test("a few slow frames show up without moving the middle", () => {
  const frames = [...Array<number>(97).fill(4), 30, 30, 90];
  assert.deepEqual(summarizeFrames(frames), { middle: 4, slowestOnePercent: 30, slowest: 90 });
});

test("no frames give no numbers", () => {
  assert.equal(summarizeFrames([]), null);
});

import assert from "node:assert/strict";
import test from "node:test";

import { headBobMeters } from "./head-bob.ts";

const settings = { amplitudeMeters: 0.04, stepLengthMeters: 0.8, fullAmplitudeSpeed: 2 };
const surveyor = (walkedMeters: number, groundSpeed: number, motionScale = 1): number =>
  headBobMeters({ walkedMeters, groundSpeed }, settings, motionScale);

const assertClose = (actual: number, expected: number): void =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test("a surveyor's helmet camera is lowest at every footfall and highest between two", () => {
  for (let step = 0; step < 20; step += 1) {
    assertClose(surveyor(step * 0.8, 2), 0);
    assertClose(surveyor((step + 0.5) * 0.8, 2), 0.04);
  }
});

test("the bob grows with speed up to its full height and stops with the walker", () => {
  assert.equal(surveyor(0.4, 0), 0);
  assertClose(surveyor(0.4, 1), 0.02);
  assertClose(surveyor(0.4, 9), 0.04);
});

test("without a speed threshold every walker bobs fully, and a resting one not at all", () => {
  const abrupt = { ...settings, fullAmplitudeSpeed: 0 };
  const bobAt = (groundSpeed: number): number =>
    headBobMeters({ walkedMeters: 0.4, groundSpeed }, abrupt, 1);
  assert.equal(bobAt(0), 0);
  assertClose(bobAt(0.1), 0.04);
});

test("a person who turned camera motion off sees no bob", () => {
  assert.equal(surveyor(0.4, 2, 0), 0);
  assertClose(surveyor(0.4, 2, 0.5), 0.02);
});

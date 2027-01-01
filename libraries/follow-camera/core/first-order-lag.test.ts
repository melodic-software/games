import assert from "node:assert/strict";
import test from "node:test";

import { firstOrderLag, settledAt } from "./first-order-lag.ts";

const assertClose = (actual: number, expected: number): void =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);

test("a thermometer in an evenly warming oven lags the same for even and uneven readings", () => {
  const ovenAt = (time: number): number => 20 + 30 * time;
  const readingAfter = (steps: number[]): number => {
    let [state, time] = [settledAt(ovenAt(0)), 0];
    for (const seconds of steps) {
      time += seconds;
      state = firstOrderLag(state, ovenAt(time), 4, seconds);
    }
    return state.output;
  };
  const expected = ovenAt(1) - (30 / 4) * (1 - Math.exp(-4));
  assertClose(readingAfter([1]), expected);
  assertClose(readingAfter([0.05, 0.4, 0.01, 0.3, 0.24]), expected);
});

test("a reading without time in between changes nothing, and the next one catches up", () => {
  const paused = firstOrderLag(settledAt(20), 50, 4, 0);
  assert.deepEqual(paused, settledAt(20));
  assert.deepEqual(firstOrderLag(paused, 50, 4, 0.5), firstOrderLag(settledAt(20), 50, 4, 0.5));
});

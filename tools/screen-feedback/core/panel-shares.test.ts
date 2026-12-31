import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import { sharesOf, wishedAfter, type Zone } from "./panel-shares.ts";

const whole = (min: number, max: number) => fc.integer({ min, max });
const someZones = fc
  .array(fc.record({ share: whole(1, 1000), isFolded: fc.boolean() }), {
    minLength: 1,
    maxLength: 5,
  })
  .map((all) => all.map((one, at): Zone => ({ ...one, id: `zone-${at}` })));
const length = whole(-10, 1500);
const text = whole(8, 40);
const always = { seed: 9, numRuns: 2000 };

const sumOf = (numbers: readonly number[]): number => numbers.reduce((sum, one) => sum + one, 0);
const ofOpen = (zones: readonly Zone[], numbers: readonly number[]): number[] =>
  numbers.filter((_, at) => !zones[at]?.isFolded);
const isNear = (one: number, other: number, most = 1e-6): boolean => Math.abs(one - other) <= most;
const zone = (share: number, isFolded = false): Zone => ({ id: `wish-${share}`, share, isFolded });

const setByHand = fc
  .record({
    zones: someZones,
    weights: fc.array(whole(1, 1000), { minLength: 5, maxLength: 5 }),
    length,
    text,
  })
  .map(({ zones, weights, ...panel }) => {
    const pulled = zones.map((one, at) => ({ ...one, share: weights[at] ?? 1 }));
    return { zones, ...panel, percentages: sharesOf(pulled, panel.length, panel.text) };
  });

test("a folded zone is as long as its head, and open ones share the rest by their wishes", () => {
  assert.deepEqual(sharesOf([zone(1), zone(5, true), zone(3)], 260, 10), [22.5, 10, 67.5]);
  assert.deepEqual(sharesOf([zone(1, true), zone(5, true)], 260, 10), [10, 10]);
});

test("a panel without a length gives each head 5 percent", () => {
  for (const none of [0, -1]) {
    assert.deepEqual(sharesOf([zone(1, true), zone(1), zone(3)], none, 10), [5, 23.75, 71.25]);
  }
});

test("beside an open zone, heads that need more than the length share it", () => {
  assert.deepEqual(sharesOf([zone(1, true), zone(1), zone(1, true)], 26, 10), [50, 0, 50]);
  const heads = Array.from({ length: 11 }, () => zone(1, true));
  assert.equal(sharesOf([zone(1), ...heads], 26, 10)[0], 0);
});

test("without an open zone, each head keeps its length also where it is too much", () => {
  assert.deepEqual(sharesOf([zone(1, true), zone(1, true)], 26, 10), [100, 100]);
});

test("no percentage is negative, and with an open zone they fill the panel", async () => {
  await fc.assert(
    fc.property(someZones, length, text, (zones, pixels, size) => {
      const shares = sharesOf(zones, pixels, size);
      assert.equal(shares.length, zones.length);
      assert.ok(shares.every((one) => one >= 0));
      assert.ok(zones.every(({ isFolded }) => isFolded) || isNear(sumOf(shares), 100));
    }),
    always,
  );
});

test("wishes after a pull by hand are whole, and their sum stays but for the rounding", async () => {
  await fc.assert(
    fc.property(setByHand, ({ zones, percentages }) => {
      const wished = wishedAfter(zones, percentages);
      const open = ofOpen(zones, wished);
      const before = ofOpen(
        zones,
        zones.map(({ share }) => share),
      );
      assert.ok(open.every((one) => Number.isInteger(one) && one >= 1));
      assert.ok(isNear(sumOf(open), sumOf(before), open.length));
      for (const [at, { share, isFolded }] of zones.entries()) {
        assert.ok(!isFolded || wished[at] === share);
      }
    }),
    always,
  );
});

test("the panel keeps what the hand set, but for one whole wish for each open zone", async () => {
  await fc.assert(
    fc.property(setByHand, ({ zones, percentages, length: pixels, text: size }) => {
      const wished = wishedAfter(zones, percentages);
      const next = zones.map((one, at) => ({ ...one, share: wished[at] ?? 0 }));
      const open = ofOpen(zones, wished);
      const rounding = (100 * open.length) / Math.max(1, sumOf(open));
      for (const [at, percent] of sharesOf(next, pixels, size).entries()) {
        assert.ok(isNear(percent, percentages[at] ?? Number.NaN, rounding + 1e-6));
      }
    }),
    always,
  );
});

test("a zone pulled shut still wishes for something, and a folded one wishes as before", () => {
  assert.deepEqual(
    wishedAfter([zone(100), zone(0.5, true), zone(300)], [0, 10, 90]),
    [1, 0.5, 400],
  );
});

test("where the hand could set nothing, the wishes stay", () => {
  assert.deepEqual(wishedAfter([zone(100), zone(7, true), zone(300)], [0, 100, 0]), [100, 7, 300]);
});

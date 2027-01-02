import assert from "node:assert/strict";
import { test } from "node:test";

import { type Moved, movedWith } from "./moved-with.ts";
import { cornersOf, type Point } from "./shapes.ts";

const corners = cornersOf({ x: 10, y: 10 }, { x: 50, y: 30 });
const rounded = (points: readonly Point[]): readonly (readonly number[])[] =>
  points.map(({ x, y }) => [Math.round(x), Math.round(y)]);

test("with one known place a shape moves as it is", () => {
  const known = { was: { x: 20, y: 20 }, now: { x: 120, y: 5 } };
  assert.deepEqual(rounded(movedWith(corners, [known])), [
    [110, -5],
    [150, -5],
    [150, 15],
    [110, 15],
  ]);
});

test("two known places turn and enlarge the points beside them", () => {
  const known: readonly [Moved, Moved] = [
    { was: { x: 20, y: 20 }, now: { x: -40, y: 40 } },
    { was: { x: 40, y: 25 }, now: { x: -50, y: 80 } },
  ];
  assert.deepEqual(rounded(movedWith(corners, known)), [
    [-20, 20],
    [-20, 100],
    [-60, 100],
    [-60, 20],
  ]);
});

test("a point on a known place goes exactly with it", () => {
  const known: readonly [Moved, Moved, Moved] = [
    { was: { x: 10, y: 10 }, now: { x: 0, y: 0 } },
    { was: { x: 50, y: 10 }, now: { x: 90, y: 20 } },
    { was: { x: 50, y: 30 }, now: { x: 80, y: 70 } },
  ];
  assert.deepEqual(movedWith(corners.slice(0, 3), known), [
    { x: 0, y: 0 },
    { x: 90, y: 20 },
    { x: 80, y: 70 },
  ]);
});

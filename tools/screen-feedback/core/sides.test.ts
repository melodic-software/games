import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import { type Box, boxAround, type Point } from "./shapes.ts";
import { changedBox, grips, type Stroke, withShift } from "./sides.ts";

const room = { width: 1280, height: 800 };
const start: Point = { x: 400, y: 300 };
const boxOf = (stroke: Stroke): Box => boxAround([stroke[0], stroke.at(-1) ?? stroke[0]]);

const inRoom = fc.record({
  x: fc.integer({ min: 0, max: room.width }),
  y: fc.integer({ min: 0, max: room.height }),
});
const nearly = (one: number, other: number): boolean => Math.abs(one - other) < 0.001;
const isInRoom = ({ x, y, width, height }: Box): boolean =>
  x >= -0.001 &&
  y >= -0.001 &&
  x + width <= room.width + 0.001 &&
  y + height <= room.height + 0.001;

test("Shift with a click adds a mark, and with a drag makes equal sides", () => {
  const click: Stroke = [start, { x: 402, y: 301 }];
  const drag: Stroke = [start, { x: 500, y: 340 }];
  const square: Stroke = [start, { x: 500, y: 400 }];
  for (const [stroke, isHeld, makesBox, expected] of [
    [click, false, true, { stroke: click, isJoining: false }],
    [click, true, true, { stroke: click, isJoining: true }],
    [drag, false, true, { stroke: drag, isJoining: false }],
    [drag, true, true, { stroke: square, isJoining: false }],
    [drag, true, false, { stroke: drag, isJoining: true }],
  ] as const) {
    assert.deepEqual(withShift(stroke, { isHeld, makesBox, room }), expected);
  }
});

test("equal sides are as long as the longer one, on the same side of the start, and in the window", async () => {
  await fc.assert(
    fc.property(inRoom, inRoom, (first, last) => {
      fc.pre(Math.hypot(last.x - first.x, last.y - first.y) >= 4);
      const { stroke } = withShift([first, last], { isHeld: true, makesBox: true, room });
      const { x, y } = stroke.at(-1) ?? first;
      const { width, height } = boxOf(stroke);
      assert.ok(nearly(width, height));
      assert.ok(isInRoom(boxOf(stroke)));
      assert.ok((x - first.x) * (last.x - first.x) >= 0 && (y - first.y) * (last.y - first.y) >= 0);
      const longest = Math.max(Math.abs(last.x - first.x), Math.abs(last.y - first.y));
      const most = Math.min(
        last.x < first.x ? first.x : room.width - first.x,
        last.y < first.y ? first.y : room.height - first.y,
      );
      assert.ok(nearly(width, Math.min(longest, most)));
    }),
  );
});

const boxes = fc
  .tuple(inRoom, inRoom)
  .map(([one, other]) => boxAround([one, other]))
  .filter(({ width, height }) => width > 0 && height > 0);
const steps = fc.record({
  x: fc.integer({ min: -900, max: 900 }),
  y: fc.integer({ min: -900, max: 900 }),
});

test("a corner that is pulled leaves the opposite one, and Shift keeps the proportion", async () => {
  await fc.assert(
    fc.property(
      boxes,
      steps,
      fc.constantFrom(...grips),
      fc.boolean(),
      (box, by, grip, isInProportion) => {
        const points = changedBox(box, { grip, by, isInProportion, room });
        const fixed = {
          x: grip.endsWith("right") ? box.x : box.x + box.width,
          y: grip.startsWith("bottom") ? box.y : box.y + box.height,
        };
        assert.ok(points.some(({ x, y }) => x === fixed.x && y === fixed.y));
        const next = boxAround(points);
        assert.ok(isInRoom(next));
        if (isInProportion) {
          assert.ok(nearly(next.width * box.height, next.height * box.width));
        }
      },
    ),
  );
});

test("a mark that is moved keeps its size, and does not leave the window", async () => {
  await fc.assert(
    fc.property(boxes, steps, (box, by) => {
      const next = boxAround(changedBox(box, { grip: "whole", by, isInProportion: false, room }));
      assert.ok(nearly(next.width, box.width) && nearly(next.height, box.height));
      assert.ok(isInRoom(next));
    }),
  );
  const outside = { x: 1200, y: -40, width: 200, height: 100 };
  const still = { grip: "whole", by: { x: 0, y: 0 }, isInProportion: false, room } as const;
  assert.deepEqual(boxAround(changedBox(outside, still)), outside);
});

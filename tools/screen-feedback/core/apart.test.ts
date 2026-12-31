import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import { movedApart } from "./apart.ts";
import { type Box, commonArea } from "./shapes.ts";

const room = { width: 360, height: 640 };
const gap = 2;
const near = (most: number) => fc.integer({ min: 0, max: most });
const crowded = fc.record({
  x: near(90),
  y: near(60),
  width: fc.integer({ min: 22, max: 40 }),
});
const anywhere = fc.record({
  x: near(room.width - 40),
  y: near(room.height - 22),
  width: fc.integer({ min: 22, max: 40 }),
});
const inCorner = anywhere.map((one) => ({
  ...one,
  x: room.width - one.width,
  y: room.height - 22,
}));
const all = fc.array(
  fc.oneof(crowded, anywhere, inCorner).map((one): Box => ({ ...one, height: 22 })),
  { maxLength: 12 },
);
const isApart = (one: Box, others: readonly Box[]): boolean =>
  others.every((other) => commonArea(one, other) === 0);

test("whatever is moved apart stays in the window, and nothing covers another", async () => {
  await fc.assert(
    fc.property(all, (wanted) => {
      const placed = movedApart(wanted, room, gap);
      for (const [at, { x, y, width, height }] of placed.entries()) {
        assert.ok(x >= 0 && y >= 0 && x + width <= room.width && y + height <= room.height);
        assert.ok(isApart({ x, y, width, height }, placed.slice(0, at)));
      }
    }),
  );
});

test("what comes first, or lies free, stays where it wants to be", async () => {
  await fc.assert(
    fc.property(all, (wanted) => {
      const placed = movedApart(wanted, room, gap);
      for (const [at, one] of wanted.entries()) {
        const isFree = isApart(one, placed.slice(0, at));
        assert.equal(isFree, placed[at]?.x === one.x && placed[at]?.y === one.y);
      }
    }),
  );
});

test("in a window without room everything stays where it wants to be", () => {
  const wanted = [1, 2, 3].map(() => ({ x: 0, y: 0, width: 22, height: 22 }));
  assert.deepEqual(movedApart(wanted, { width: 30, height: 30 }, gap), wanted);
});

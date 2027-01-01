import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import { drawnAround, isAround } from "./around.ts";
import { type Box, boxAround, cornersOf, type Drawing, type Shape } from "./shapes.ts";

const length = (least: number, most: number) => fc.integer({ min: least, max: most });
const box = fc.record({
  x: length(0, 1200),
  y: length(0, 900),
  width: length(8, 300),
  height: length(8, 200),
});
const percent = (least: number, most: number) =>
  fc.integer({ min: least, max: most }).map((one) => one / 100);
const nearMiddle = { left: percent(20, 45), top: percent(20, 45), wide: percent(2, 35) };
const anywhere = { left: percent(-20, 100), top: percent(-20, 100), wide: percent(1, 100) };
const placed = fc.oneof(
  fc.record({ ...nearMiddle, high: percent(2, 35), now: box }),
  fc.record({ ...anywhere, high: percent(1, 100), now: box }),
);
const things = fc.array(placed, { minLength: 1, maxLength: 5 });
type Placed = Readonly<Record<"left" | "top" | "wide" | "high", number>>;
const boxIn = (drawn: Box, { left, top, wide, high }: Placed): Box => ({
  x: drawn.x + left * drawn.width,
  y: drawn.y + top * drawn.height,
  width: Math.max(1, wide * drawn.width),
  height: Math.max(1, high * drawn.height),
});
const kinds = fc.constantFrom("rectangle" as const, "ellipse" as const);

const cornersOfBox = ({ x, y, width, height }: Box) =>
  cornersOf({ x, y }, { x: x + width, y: y + height });
const drawnAs = (kind: "rectangle" | "ellipse", on: Box, drawn: Box): Shape => ({
  kind,
  points: cornersOfBox({ ...drawn, x: drawn.x - on.x, y: drawn.y - on.y }),
  size: { width: on.width, height: on.height },
});
function holds({ kind, points }: Drawing, thing: Box, most = 1): boolean {
  const { x, y, width, height } = boxAround(points);
  const [right, below] = [width / 2, height / 2];
  return cornersOfBox(thing).every((corner) => {
    const [far, deep] = [(corner.x - x - right) / right, (corner.y - y - below) / below];
    const reach =
      kind === "ellipse" ? Math.hypot(far, deep) : Math.max(Math.abs(far), Math.abs(deep));
    return reach <= most;
  });
}

test("what a shape was drawn around stays inside, wherever the page puts it", async () => {
  const held = { rectangle: 0, ellipse: 0 };
  await fc.assert(
    fc.property(kinds, box, things, (kind, drawn, places) => {
      const all = places.map((place) => ({ before: boxIn(drawn, place), now: place.now }));
      const [first, ...others] = all.map(({ before, now }) => ({
        shape: drawnAs(kind, before, drawn),
        now,
      }));
      assert.ok(first);
      const next = drawnAround([first, ...others]);
      for (const { before, now } of all) {
        if (holds({ kind, points: cornersOfBox(drawn) }, before)) {
          held[kind] += 1;
          assert.ok(holds(next, now, 1 + 1e-6));
        }
      }
    }),
    { numRuns: 1000 },
  );
  assert.ok(Math.min(held.rectangle, held.ellipse) > 200, JSON.stringify(held));
});

test("a shape stays as it was drawn while its things stay where they are", async () => {
  await fc.assert(
    fc.property(kinds, box, things, (kind, drawn, places) => {
      const all = places.map((place) => boxIn(drawn, place));
      const [first, ...others] = all.map((now) => ({ shape: drawnAs(kind, now, drawn), now }));
      assert.ok(first);
      const next = boxAround(drawnAround([first, ...others]).points);
      for (const side of ["x", "y", "width", "height"] as const) {
        assert.ok(Math.abs(next[side] - drawn[side]) <= 1e-6, side);
      }
    }),
  );
});

test("the margins stay as the person drew them", () => {
  const before = { x: 100, y: 100, width: 120, height: 40 };
  const shape = drawnAs("rectangle", before, { x: 90, y: 95, width: 150, height: 60 });
  const now = { x: 10, y: 300, width: 60, height: 80 };
  assert.deepEqual(boxAround(drawnAround([{ shape, now }]).points), {
    x: 0,
    y: 295,
    width: 90,
    height: 100,
  });
});

test("a margin inside a thing grows and shrinks with it", () => {
  const before = { x: 100, y: 100, width: 200, height: 100 };
  const shape = drawnAs("rectangle", before, { x: 120, y: 110, width: 160, height: 80 });
  for (const [now, wanted] of [
    [
      { x: 0, y: 0, width: 400, height: 200 },
      { x: 40, y: 20, width: 320, height: 160 },
    ],
    [
      { x: 0, y: 0, width: 100, height: 50 },
      { x: 10, y: 5, width: 80, height: 40 },
    ],
  ] as const) {
    assert.deepEqual(boxAround(drawnAround([{ shape, now }]).points), wanted);
  }
});

test("a shape is around a thing when it holds more than half of it", () => {
  const thing = { x: 0, y: 0, width: 100, height: 40 };
  for (const [width, wanted] of [
    [51, true],
    [50, false],
  ] as const) {
    assert.equal(isAround(drawnAs("ellipse", thing, { ...thing, width })), wanted);
  }
});

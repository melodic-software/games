import assert from "node:assert/strict";
import { test } from "node:test";

import { cornersOf, kindOf, type Point, shapeOf, simplified, svgOf } from "./shapes.ts";

const size = { width: 200, height: 100 };

test("what is drawn can be read again, and says what it is", () => {
  const cases = {
    target: { points: [{ x: 12, y: 40 }], isClosed: false, size },
    rectangle: { points: cornersOf({ x: -4, y: 10 }, { x: 90, y: 60 }), isClosed: true, size },
    drawing: { points: cornersOf({ x: 0, y: 0 }, { x: 9, y: 9 }), isClosed: false, size },
  };
  for (const [kind, shape] of Object.entries(cases)) {
    const read = shapeOf(svgOf(shape));
    assert.deepEqual(read, shape);
    assert.equal(kindOf(shape), kind);
  }
  assert.equal(shapeOf("<svg/>"), undefined);
});

test("a drawing keeps its form with few points", () => {
  const round: Point[] = Array.from({ length: 400 }, (_, step) => ({
    x: 100 + 80 * Math.cos(step / 64),
    y: 100 + 80 * Math.sin(step / 64),
  }));
  const few = simplified(round);
  assert.ok(few.length < 40, `${few.length} points`);
  for (const point of round) {
    const nearest = Math.min(...few.map(({ x, y }) => Math.hypot(x - point.x, y - point.y)));
    assert.ok(nearest < 20);
  }
  assert.deepEqual(simplified([round[0], round[0], round[0]] as Point[]).length, 2);
});

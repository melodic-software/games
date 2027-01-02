import assert from "node:assert/strict";
import test from "node:test";

import { arrange, type Place } from "./arrange.ts";

const room = { width: 1920, height: 900 };
const base = { room, gap: 4, chosen: 0, isFilling: false };
const near = 0.01;

function check(places: readonly Place[], aspects: readonly number[]): void {
  assert.equal(places.length, aspects.length);
  for (const [index, { left, top, width, height }] of places.entries()) {
    assert.ok(left >= -near && top >= -near, `${index} is inside`);
    assert.ok(left + width <= room.width + near && top + height <= room.height + near);
    assert.ok(Math.abs(width / height - (aspects[index] ?? 0)) < near, "no picture is stretched");
    for (const other of places.slice(index + 1)) {
      const isApart =
        left + width <= other.left + near ||
        other.left + other.width <= left + near ||
        top + height <= other.top + near ||
        other.top + other.height <= top + near;
      assert.ok(isApart, "pictures do not cover each other");
    }
  }
}

test("pictures of any number and shape fit, whole and apart", () => {
  for (const shape of [0.5, 2 / 3, 1, 1.5, 2.4]) {
    for (let count = 1; count <= 8; count += 1) {
      const aspects = Array.from({ length: count }, (_, index) => shape * (1 + (index % 3) * 0.02));
      for (let chosen = 0; chosen < count; chosen += 1) {
        check(arrange({ ...base, aspects, chosen }), aspects);
      }
    }
  }
});

test("the picture that is judged is never small", () => {
  for (const shape of [2 / 3, 1, 1.5]) {
    const places = arrange({ ...base, aspects: Array(5).fill(shape), chosen: 3 });
    const { width = 0, height = 0 } = places[3] ?? {};
    const alone = Math.min(room.height, room.width / shape);
    assert.ok(height > alone * 0.7, `${shape}: ${width} by ${height}`);
  }
});

test("close up, every window takes all the room there is", () => {
  const places = arrange({ ...base, aspects: [1.5, 1.5, 1.5], isFilling: true });
  assert.ok(places.every(({ height }) => height === room.height));
  assert.equal(Math.round(places.reduce((sum, { width }) => sum + width, 8)), room.width);
});

test("close up, a window begins at a whole pixel, and the last one ends inside", () => {
  for (const gap of [3, 3.4, 4]) {
    const places = arrange({ ...base, gap, aspects: [1.5, 1.5], isFilling: true });
    const [, last] = places;
    assert.ok(last && Number.isInteger(last.left));
    assert.ok(last.left + last.width <= room.width, `${last.left + last.width}`);
  }
});

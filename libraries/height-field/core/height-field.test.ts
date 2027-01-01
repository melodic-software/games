import assert from "node:assert/strict";
import test from "node:test";

import { cellAt, createHeightField, gradientAt, interpolateHeight, raycast } from "./index.ts";

const roofGrid = { columns: 12, rows: 8, cellSize: 0.25, minX: -1, minZ: 4 };
const centerOf = (grid: typeof roofGrid, cell: number): readonly [x: number, z: number] => [
  grid.minX + ((cell % grid.columns) + 0.5) * grid.cellSize,
  grid.minZ + (Math.floor(cell / grid.columns) + 0.5) * grid.cellSize,
];
const fieldOf = (heightAt: (x: number, z: number) => number, grid = roofGrid) =>
  createHeightField(
    grid,
    Array.from({ length: grid.columns * grid.rows }, (_, cell) =>
      heightAt(...centerOf(grid, cell)),
    ),
  );
const isNear = (actual: number | undefined, expected: number, tolerance = 1e-9): boolean =>
  actual !== undefined && Math.abs(actual - expected) <= tolerance;

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

test("a pitched roof has its exact height and gradient between the cells", () => {
  const roof = fieldOf((x, z) => 3 + 0.5 * x - 0.25 * z);
  const random = seededRandom(7);
  for (let count = 0; count < 200; count += 1) {
    const x = -0.875 + random() * 2.75;
    const z = 4.125 + random() * 1.75;
    assert.ok(isNear(interpolateHeight(roof, x, z), 3 + 0.5 * x - 0.25 * z));
    for (const spacing of [undefined, 0.01, 1]) {
      const [alongX, alongZ] = gradientAt(roof, x, z, spacing) ?? [];
      assert.ok(isNear(alongX, 0.5));
      assert.ok(isNear(alongZ, -0.25));
    }
  }
});

test("a wide spacing smooths ripples out of the gradient of a sand bed", () => {
  const ripples = fieldOf((x) => (Math.floor((x + 1) / 0.25) % 2) * 0.1);
  const [narrow = 0] = gradientAt(ripples, 0.5, 5, 0.1) ?? [];
  const [wide = 0] = gradientAt(ripples, 0.5, 5, 0.5) ?? [];
  assert.ok(Math.abs(narrow) > 0.3);
  assert.ok(isNear(wide, 0));
});

test("the rim keeps the height of its outermost cells, and there is nothing beyond it", () => {
  const roof = fieldOf((x) => 0.5 * x);
  assert.ok(isNear(interpolateHeight(roof, -1, 4), 0.5 * -0.875));
  assert.ok(isNear(interpolateHeight(roof, 1.99, 5.99), 0.5 * 1.875));
  for (const [x, z] of [
    [-1.01, 5],
    [2, 5],
    [0, 3.99],
    [0, 6],
  ] as const) {
    assert.equal(interpolateHeight(roof, x, z), undefined);
    assert.equal(gradientAt(roof, x, z), undefined);
    assert.equal(cellAt(roof, x, z), undefined);
  }
});

test("every cell is found at its center", () => {
  for (let cell = 0; cell < roofGrid.columns * roofGrid.rows; cell += 1) {
    assert.equal(cellAt(roofGrid, ...centerOf(roofGrid, cell)), cell);
  }
});

test("a field of a single cell is level", () => {
  const slab = createHeightField({ columns: 1, rows: 1, cellSize: 2, minX: 0, minZ: 0 }, [5]);
  assert.equal(interpolateHeight(slab, 0.3, 1.9), 5);
  assert.deepEqual(gradientAt(slab, 1, 1), [0, 0]);
  assert.deepEqual(raycast(slab, { origin: [1, 9, 1], direction: [0, -3, 0] }, 10), {
    point: [1, 5, 1],
    distance: 4,
  });
});

test("a sonar pulse meets a sloping seabed where geometry says", () => {
  const seabed = fieldOf((x) => -10 + 0.5 * x);
  const hit = raycast(seabed, { origin: [0, -8, 5], direction: [1, -2, 0] }, 50);
  assert.ok(isNear(hit?.point[0], 0.8));
  assert.ok(isNear(hit?.point[1], -9.6));
  assert.ok(isNear(hit?.distance, Math.sqrt(0.8 ** 2 + 1.6 ** 2)));
  const reach = hit?.distance ?? 0;
  const pulse = { origin: [0, -8, 5], direction: [1, -2, 0] } as const;
  assert.equal(raycast(seabed, pulse, reach - 0.001), undefined);
  assert.ok(raycast(seabed, pulse, reach + 0.001));
});

test("a ray beside, above or away from the field meets nothing", () => {
  const seabed = fieldOf(() => -10);
  for (const ray of [
    { origin: [-3, 0, 5], direction: [0, -1, 0] },
    { origin: [-3, 0, 5], direction: [0, -1, 1] },
    { origin: [-3, -5, 5], direction: [1, 0, 0] },
    { origin: [0, 0, 5], direction: [0, 1, 0] },
    { origin: [-3, 0, 5], direction: [-1, -1, 0] },
  ] as const) {
    assert.equal(raycast(seabed, ray, 100), undefined);
  }
});

test("the ground is solid, so a ray that enters it from the side stops at the rim", () => {
  const seabed = fieldOf(() => -10);
  const hit = raycast(seabed, { origin: [-3, -12, 5], direction: [1, 0, 0] }, 100);
  assert.deepEqual(hit?.point, [-1, -12, 5]);
});

test("a ray is stopped by a saddle that is low where the ray enters and leaves it", () => {
  const pass = createHeightField(
    { columns: 2, rows: 2, cellSize: 1, minX: 0, minZ: 0 },
    [0, 1, 1, 0],
  );
  const hit = raycast(pass, { origin: [0.5, 0.3, 0.5], direction: [1, 0, 1] }, 9);
  assert.ok(isNear(hit?.point[0], 0.5 + (1 - Math.sqrt(1 - 2 * 0.3)) / 2));
});

test("a hit lies on the surface, and nothing stands in the way of it", () => {
  const random = seededRandom(2027);
  let hits = 0;
  for (let count = 0; count < 400; count += 1) {
    const seabed = fieldOf(() => random() * 0.8);
    const origin = [-1.5 + random() * 4, 0.9 + random(), 3.5 + random() * 3] as const;
    const direction = [random() * 2 - 1, -random(), random() * 2 - 1] as const;
    const hit = raycast(seabed, { origin, direction }, 20);
    const length = Math.hypot(...direction);
    const clearanceAt = (distance: number): number => {
      const [x, y, z] = origin.map(
        (start, axis) => start + ((direction[axis] ?? 0) / length) * distance,
      ) as [number, number, number];
      return y - (interpolateHeight(seabed, x, z) ?? Number.NEGATIVE_INFINITY);
    };
    for (let distance = 0; distance < (hit?.distance ?? 20) - 1e-6; distance += 0.01) {
      assert.ok(clearanceAt(distance) > -1e-9);
    }
    if (hit) {
      hits += 1;
      const [x, y, z] = hit.point;
      const surface = interpolateHeight(seabed, x, z);
      assert.ok(surface === undefined || y <= surface + 1e-9);
    }
  }
  assert.ok(hits > 100);
});

test("no function is used that computers may round differently", (t) => {
  const exact = new Set(["abs", "ceil", "floor", "max", "min", "sqrt"]);
  const names = Object.getOwnPropertyNames(Math).filter(
    (name) => typeof Reflect.get(Math, name) === "function" && !exact.has(name),
  );
  for (const name of names) {
    t.mock.method(Math, name as "sin", () => assert.fail(`Math.${name} was used`));
  }
  const seabed = fieldOf((x) => -10 + 0.5 * x);
  assert.ok(raycast(seabed, { origin: [0, -8, 5], direction: [1, -2, 0.1] }, 50));
  assert.ok(gradientAt(seabed, 0.3, 5));
});

test("what is no height field or no ray is refused", () => {
  assert.throws(() => createHeightField(roofGrid, [1, 2, 3]), /96 cells were given 3 heights/);
  for (const broken of [{ columns: 0 }, { rows: 1.5 }, { cellSize: 0 }, { minX: Number.NaN }]) {
    assert.throws(() => fieldOf(() => 0, { ...roofGrid, ...broken }), RangeError);
  }
  assert.throws(() => fieldOf((x) => (x > 1 ? Number.NaN : 0)), /height of cell 8 is not/);
  const level = fieldOf(() => 0);
  assert.throws(() => level.heightAt(96), /no cell 96/);
  assert.throws(() => gradientAt(level, 0, 5, 0), RangeError);
  assert.throws(() => raycast(level, { origin: [0, 1, 5], direction: [0, 0, 0] }, 9), RangeError);
  for (const origin of [
    [Number.NaN, 1, 5],
    [0, Number.NEGATIVE_INFINITY, 5],
  ] as const) {
    assert.throws(() => raycast(level, { origin, direction: [0, -1, 0] }, 9), RangeError);
  }
  assert.throws(
    () => raycast(level, { origin: [0, 1, 5], direction: [0, -1, 0] }, Number.POSITIVE_INFINITY),
    RangeError,
  );
});

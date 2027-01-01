import assert from "node:assert/strict";
import test from "node:test";

import { createHeightField, type HeightField } from "@melodic-software/height-field";

import { createGranularFlow, type GranularFlow, startingGranularSettings } from "./index.ts";

const FRAME = 1 / 60;
const floorOf = (
  columns: number,
  rows: number,
  cellSize: number,
  heightAt: (column: number, row: number) => number = () => 0,
): HeightField =>
  createHeightField(
    { columns, rows, cellSize, minX: 0, minZ: 0 },
    Array.from({ length: columns * rows }, (_, cell) =>
      heightAt(cell % columns, Math.floor(cell / columns)),
    ),
  );
const cellsOf = ({ columns, rows }: HeightField): number[] => [...new Array(columns * rows).keys()];
const volumeOf = (field: HeightField, floor: HeightField): number =>
  cellsOf(field).reduce((sum, cell) => sum + field.heightAt(cell) - floor.heightAt(cell), 0) *
  field.cellSize ** 2;
const heightsOf = (field: HeightField): number[] =>
  cellsOf(field).map((cell) => field.heightAt(cell));
const isNear = (actual: number, expected: number, tolerance: number): boolean =>
  Math.abs(actual - expected) <= tolerance;

function steepestSlope(
  field: HeightField,
  floor: HeightField,
  { minimumDepth } = startingGranularSettings,
): number {
  const { columns, cellSize } = field;
  const slopes = cellsOf(field)
    .filter((cell) => field.heightAt(cell) - floor.heightAt(cell) > minimumDepth * (1 + 1e-6))
    .flatMap((cell) =>
      [
        cell % columns > 0 ? cell - 1 : cell,
        cell % columns < columns - 1 ? cell + 1 : cell,
        cell >= columns ? cell - columns : cell,
        cell < columns * (field.rows - 1) ? cell + columns : cell,
      ].map((next) => (field.heightAt(cell) - field.heightAt(next)) / cellSize),
    );
  return Math.max(0, ...slopes);
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

function runUntilRest(flow: GranularFlow, mostSeconds = 100): void {
  for (let time = 0; time < mostSeconds && !flow.isAtRest; time += FRAME) {
    flow.step(FRAME);
  }
  assert.ok(flow.isAtRest, `still moving after ${mostSeconds} s`);
}

function dumpGravel(floor: HeightField): GranularFlow {
  const flow = createGranularFlow({ floor, tracers: 1 });
  for (let row = 9; row < 15; row += 1) {
    for (let column = 9; column < 15; column += 1) {
      flow.pour(row * 24 + column, 2, { tracers: [(column - 9) / 5] });
    }
  }
  return flow;
}

test("a truckload of gravel spreads into a heap and stays there", () => {
  const yard = floorOf(24, 24, 0.5);
  const gravel = dumpGravel(yard);
  const volume = volumeOf(gravel, yard);
  for (let frame = 0; frame < 600; frame += 1) {
    gravel.step(FRAME);
    assert.ok(isNear(volumeOf(gravel, yard), volume, volume * 1e-9));
  }
  assert.ok(gravel.isAtRest);
  const heap = heightsOf(gravel);
  const { kineticFriction, staticFriction } = startingGranularSettings;
  assert.ok(steepestSlope(gravel, yard) <= staticFriction);
  assert.ok(steepestSlope(gravel, yard) > kineticFriction * 0.8);
  assert.ok(Math.max(...heap) < 1.6);
  assert.ok((heap[12 * 24 + 7] ?? 0) > 0.1, "it spread beyond where it was dumped");
  gravel.step(10);
  assert.deepEqual(heightsOf(gravel), heap);
});

test("a heap dumped evenly is the same from all four sides", () => {
  const heap = heightsOf(dumpGravel(floorOf(24, 24, 0.5)));
  const gravel = dumpGravel(floorOf(24, 24, 0.5));
  runUntilRest(gravel);
  const settled = heightsOf(gravel);
  assert.notDeepEqual(settled, heap);
  for (let cell = 0; cell < 24 * 24; cell += 1) {
    const [column, row] = [cell % 24, Math.floor(cell / 24)];
    for (const twin of [row * 24 + 23 - column, (23 - row) * 24 + column, column * 24 + row]) {
      assert.ok(isNear(settled[cell] ?? 0, settled[twin] ?? 1, 1e-6));
    }
  }
});

test("a mixture keeps the amount of each ingredient", () => {
  const yard = floorOf(24, 24, 0.5);
  const gravel = dumpGravel(yard);
  const amount = (): number =>
    cellsOf(yard).reduce((sum, cell) => sum + gravel.heightAt(cell) * gravel.tracerAt(cell, 0), 0);
  const before = amount();
  assert.ok(isNear(before, 36, 1e-9));
  runUntilRest(gravel);
  assert.ok(isNear(amount(), before, before * 1e-9));
});

test("material of any shape on any ground keeps its volume, rests, and is nowhere too steep", () => {
  const random = seededRandom(5);
  for (let count = 0; count < 60; count += 1) {
    const columns = 1 + Math.floor(random() * 16);
    const rows = 1 + Math.floor(random() * 16);
    const cellSize = [0.02, 0.1, 0.5, 2][Math.floor(random() * 4)] ?? 1;
    const kineticFriction = random();
    const staticFriction = kineticFriction + 0.02 + random() * 0.3;
    const settings = {
      ...startingGranularSettings,
      staticFriction,
      kineticFriction,
      weakenedFriction: kineticFriction * random(),
      minimumDepth: (0.2 + random() * 0.79) * (staticFriction - kineticFriction) * cellSize,
    };
    const [tiltX, tiltZ, roughness] = [random() * 2 - 1, random() * 2 - 1, random() * 2];
    const floor = floorOf(
      columns,
      rows,
      cellSize,
      (column, row) => (tiltX * column + tiltZ * row + roughness * random()) * cellSize,
    );
    const bed = cellsOf(floor).map(() => (random() < 0.5 ? 0 : random() * 2 * cellSize));
    const flow = createGranularFlow({
      floor,
      bedDepthAt: (cell) => bed[cell] ?? 0,
      tracers: 1,
      bedTracerAt: () => 0.5,
      settings,
    });
    for (let load = 0; load < 3; load += 1) {
      flow.pour(Math.floor(random() * columns * rows), random() * 5 * cellSize, {
        velocity: [random() * 20 - 10, random() * 20 - 10],
        tracers: [0.5],
      });
    }
    const volume = volumeOf(flow, floor);
    runUntilRest(flow);
    assert.ok(isNear(volumeOf(flow, floor), volume, volume * 1e-9));
    assert.ok(steepestSlope(flow, floor, settings) <= staticFriction + 1e-9);
    for (const cell of cellsOf(floor)) {
      assert.ok(isNear(flow.tracerAt(cell, 0), 0.5, 1e-9));
    }
  }
});

test("a bed slides only if it is steeper than friction can hold", () => {
  const ridge = (slope: number): GranularFlow =>
    createGranularFlow({
      floor: floorOf(21, 5, 1),
      bedDepthAt: (cell) => 10 - slope * Math.abs((cell % 21) - 10),
    });
  const gentle = ridge(0.69);
  const before = heightsOf(gentle);
  gentle.step(5);
  assert.ok(gentle.isAtRest);
  assert.deepEqual(heightsOf(gentle), before);
  const steep = ridge(0.71);
  steep.step(5);
  assert.ok(steep.heightAt(2 * 21 + 10) < 10 - 0.05);
});

test("snow on a plane speeds up by gravity less friction", () => {
  const roof = floorOf(200, 1, 1, (column) => -column);
  const snow = createGranularFlow({
    floor: roof,
    settings: { ...startingGranularSettings, weakenedFriction: 0.6, turbulentFriction: 1e15 },
  });
  for (let cell = 20; cell < 180; cell += 1) {
    snow.pour(cell, 0.5);
  }
  for (let frame = 0; frame < 60; frame += 1) {
    snow.step(FRAME);
  }
  assert.ok(isNear(snow.velocityAt(100)[0], (9.81 * (1 - 0.6)) / (1 + 1), 1e-9));
  assert.equal(snow.velocityAt(100)[1], 0);
});

test("air and turbulence hold snow to a terminal speed", () => {
  const roof = floorOf(400, 1, 1, (column) => -column);
  const snow = createGranularFlow({
    floor: roof,
    settings: { ...startingGranularSettings, weakenedFriction: 0.6, turbulentFriction: 100 },
  });
  for (let cell = 0; cell < 400; cell += 1) {
    snow.pour(cell, 0.5);
  }
  snow.step(10);
  assert.ok(isNear(snow.velocityAt(250)[0], Math.sqrt((100 * 0.5 * (1 - 0.6)) / (1 + 1)), 0.1));
});

test("fast snow runs further when friction weakens with speed", () => {
  const runout = (weakenedFriction: number): number => {
    const slope = floorOf(300, 1, 1, (column) => Math.max(0, 40 - column));
    const snow = createGranularFlow({
      floor: slope,
      settings: { ...startingGranularSettings, weakenedFriction, turbulentFriction: 1e9 },
    });
    for (let cell = 2; cell < 8; cell += 1) {
      snow.pour(cell, 1);
    }
    runUntilRest(snow);
    return cellsOf(slope).findLastIndex(
      (cell) => snow.heightAt(cell) > slope.heightAt(cell) + 0.01,
    );
  };
  assert.ok(runout(0.2) > runout(0.6) + 10);
});

test("an avalanche grows by the snow that it takes along", () => {
  const moved = (entrainmentRate: number): number => {
    const slope = floorOf(120, 1, 1, (column) => -0.65 * column);
    const snow = createGranularFlow({
      floor: slope,
      bedDepthAt: () => 1,
      settings: { ...startingGranularSettings, entrainmentRate },
    });
    snow.pour(5, 0.6, { velocity: [6, 0] });
    for (let frame = 0; frame < 240; frame += 1) {
      snow.step(FRAME);
    }
    return cellsOf(slope).reduce((sum, cell) => sum + snow.flowDepthAt(cell), 0);
  };
  assert.ok(moved(0.02) > moved(0) * 1.3);
});

test("grain climbs a step only as high as its speed carries it", () => {
  const overStep = (speed: number): number => {
    const silo = floorOf(20, 1, 1, (column) => (column < 10 ? 0 : 1));
    const grain = createGranularFlow({ floor: silo });
    grain.pour(9, 0.2, { velocity: [speed, 0] });
    runUntilRest(grain);
    return cellsOf(silo)
      .slice(10)
      .reduce((sum, cell) => sum + grain.heightAt(cell) - 1, 0);
  };
  assert.equal(overStep(3), 0);
  assert.ok(overStep(8) > 0.01);
});

test("a side is a wall, unless it is an outlet", () => {
  const chute = floorOf(5, 30, 0.5, (_, row) => -row * 0.5);
  const grainOn = (outlets: readonly ("minX" | "maxZ")[]): GranularFlow => {
    const grain = createGranularFlow({ floor: chute, outlets });
    for (let column = 0; column < 5; column += 1) {
      grain.pour(5 * 5 + column, 1);
    }
    runUntilRest(grain);
    return grain;
  };
  assert.ok(isNear(volumeOf(grainOn([]), chute), 1.25, 1e-9));
  assert.ok(isNear(volumeOf(grainOn(["minX"]), chute), 1.25, 1e-9));
  const drained = grainOn(["maxZ"]);
  const film = startingGranularSettings.minimumDepth;
  assert.ok(cellsOf(chute).every((cell) => drained.heightAt(cell) - chute.heightAt(cell) <= film));
});

test("a shovel finds the layers of the ground, and mixed sand on top of them", () => {
  const pit = floorOf(3, 3, 1);
  const ground = createGranularFlow({
    floor: pit,
    bedDepthAt: () => 2,
    tracers: 2,
    bedTracerAt: (_, height, tracer) => Number(tracer === (height > 1.5 ? 0 : 1)),
  });
  const middle = 4;
  assert.deepEqual(
    [0, 1].map((tracer) => ground.tracerAt(middle, tracer)),
    [1, 0],
  );
  assert.equal(ground.entrain(middle, 0.5, [0, 3]), 0.5);
  assert.deepEqual(
    [0, 1].map((tracer) => ground.tracerAt(middle, tracer)),
    [1, 0],
  );
  assert.deepEqual(ground.velocityAt(middle), [0, 3]);
  assert.equal(ground.entrain(middle, 0.5), 0.5);
  assert.deepEqual(
    [0, 1].map((tracer) => ground.tracerAt(middle, tracer)),
    [0.5, 0.5],
  );
  assert.deepEqual(ground.velocityAt(middle), [0, 1.5]);
  assert.equal(ground.entrain(middle, 9), 1, "there is no more above the floor");
  assert.equal(ground.heightAt(middle), 2);
});

test("whoever draws the sand learns of every cell that changed", () => {
  const dune = floorOf(40, 30, 0.5);
  const sand = createGranularFlow({ floor: dune });
  sand.step(FRAME);
  assert.equal(sand.takeDirtyRectangle(), undefined);
  sand.pour(12 * 40 + 20, 3, { velocity: [4, 0] });
  let before = heightsOf(dune);
  for (let frame = 0; frame < 6000 && !sand.isAtRest; frame += 1) {
    sand.step(FRAME);
    const dirty = sand.takeDirtyRectangle();
    const after = heightsOf(sand);
    after.forEach((height, cell) => {
      const [column, row] = [cell % 40, Math.floor(cell / 40)];
      const isInside =
        dirty !== undefined &&
        column >= dirty.firstColumn &&
        column <= dirty.lastColumn &&
        row >= dirty.firstRow &&
        row <= dirty.lastRow;
      assert.ok(isInside || height === before[cell], `cell ${cell} changed unseen`);
    });
    assert.ok(!dirty || dirty.lastColumn - dirty.firstColumn < 39, "far cells are left alone");
    before = after;
  }
  assert.ok(sand.isAtRest);
});

test("no function is used that computers may round differently", (t) => {
  const exact = new Set(["abs", "ceil", "floor", "max", "min", "sqrt"]);
  const names = Object.getOwnPropertyNames(Math).filter(
    (name) => typeof Reflect.get(Math, name) === "function" && !exact.has(name),
  );
  for (const name of names) {
    t.mock.method(Math, name as "sin", () => assert.fail(`Math.${name} was used`));
  }
  const yard = floorOf(24, 24, 0.5);
  const [gravel, again] = [dumpGravel(yard), dumpGravel(yard)];
  gravel.step(1);
  again.step(1);
  assert.deepEqual(heightsOf(again), heightsOf(gravel));
});

test("grains too coarse for small cells are refused, because they could never rest", () => {
  const tray = floorOf(20, 1, 0.02);
  const bedDepthAt = (cell: number): number => 0.4 - 0.8 * 0.02 * cell;
  assert.throws(
    () => createGranularFlow({ floor: tray, bedDepthAt }),
    /cells of 0\.02, minimumDepth can be at most 0\.00/,
  );
  const settings = { ...startingGranularSettings, minimumDepth: 0.001 };
  const sand = createGranularFlow({ floor: tray, bedDepthAt, settings });
  assert.ok(steepestSlope(sand, tray, settings) > settings.staticFriction);
  runUntilRest(sand);
  assert.ok(steepestSlope(sand, tray, settings) <= settings.staticFriction);
});

test("impossible input is refused", () => {
  const floor = floorOf(2, 2, 1);
  const flow = createGranularFlow({ floor, tracers: 1 });
  assert.throws(() => flow.pour(4, 1, { tracers: [1] }), /no cell 4/);
  assert.throws(() => flow.pour(0, -1, { tracers: [1] }), /poured depth is -1/);
  assert.throws(() => flow.pour(0, 1, { tracers: [1, 2] }), /1 tracers were given 2 shares/);
  assert.throws(() => flow.pour(0, 1, { velocity: [Number.NaN, 0], tracers: [0] }), /velocity/);
  assert.throws(() => flow.pour(0, 1, { tracers: [Number.NaN] }), /share of a tracer/);
  flow.pour(0, 1, { tracers: [1] });
  assert.equal(flow.tracerAt(0, 0), 1, "a refused load leaves nothing behind");
  assert.throws(() => flow.entrain(0, 1, [0, Number.NaN]), /velocity/);
  assert.throws(() => flow.step(Number.NaN), /duration of a step/);
  assert.throws(() => flow.tracerAt(0, 1), /no tracer 1/);
  assert.throws(() => createGranularFlow({ floor, bedDepthAt: () => -1 }), /depth of the bed/);
  for (const broken of [
    { gravity: 0 },
    { minimumDepth: -1 },
    { kineticFriction: 0.9 },
    { staticFriction: 0.6 },
  ]) {
    const settings = { ...startingGranularSettings, ...broken };
    assert.throws(() => createGranularFlow({ floor, settings }), RangeError);
  }
});

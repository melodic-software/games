import assert from "node:assert/strict";
import test from "node:test";

import { createFront, type Medium } from "./index.ts";

const pane = { columns: 61, rows: 61, cellSize: 0.1, speedAt: () => 2 } satisfies Medium;
const middle = 30 * 61 + 30;
const distanceFrom = (from: number, cell: number, { columns, cellSize }: Medium): number =>
  cellSize *
  Math.hypot(
    (cell % columns) - (from % columns),
    Math.floor(cell / columns) - Math.floor(from / columns),
  );

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

test("frost at 2 m/s has gone 2 m after a second, in every direction, at any frame rate", () => {
  for (const framesPerSecond of [1, 30, 60]) {
    const frost = createFront(pane);
    frost.seed(middle);
    const frozen = new Set<number>();
    for (let frame = 0; frame < framesPerSecond; frame += 1) {
      for (const cell of frost.advance(1 / framesPerSecond)) {
        assert.ok(!frozen.has(cell), "a cell freezes once");
        frozen.add(cell);
      }
    }
    for (let cell = 0; cell < 61 * 61; cell += 1) {
      const distance = distanceFrom(middle, cell, pane);
      assert.ok(!frozen.has(cell) || distance < 2 + pane.cellSize, `too early at ${distance} m`);
      assert.ok(frozen.has(cell) || distance > 2 - pane.cellSize, `too late at ${distance} m`);
    }
  }
});

test("arrival times do not depend on how often the front is advanced", () => {
  const random = seededRandom(11);
  for (let count = 0; count < 20; count += 1) {
    const speeds = Array.from({ length: 300 }, () => (random() < 0.2 ? 0 : 0.5 + random()));
    const moor = {
      columns: 20,
      rows: 15,
      cellSize: 5,
      speedAt: (cell: number) => speeds[cell] ?? 0,
    };
    const [once, often] = [createFront(moor), createFront(moor)];
    for (const fire of [once, often]) {
      fire.seed(speeds.findIndex((speed) => speed > 0));
    }
    const order = once.advance(1000);
    const orderOften = Array.from({ length: 1000 }, () => often.advance(1)).flat();
    assert.deepEqual(orderOften, order);
    const arrivals = order.map((cell) => once.arrivalTimeAt(cell) ?? Number.NaN);
    assert.deepEqual(
      order.map((cell) => often.arrivalTimeAt(cell)),
      arrivals,
    );
    assert.deepEqual(
      arrivals,
      arrivals.toSorted((one, other) => one - other),
    );
  }
});

test("a fire goes around a river and never into it", () => {
  const river = (cell: number): boolean => cell % 21 === 10 && cell >= 21;
  const plain = { columns: 21, rows: 21, cellSize: 1, speedAt: () => 1 };
  const fire = createFront({ ...plain, speedAt: (cell) => (river(cell) ? 0 : 1) });
  fire.seed(20 * 21 + 5);
  const burned = fire.advance(1000);
  assert.equal(burned.length, 21 * 21 - 20);
  assert.ok(!burned.some(river));
  const across = 20 * 21 + 15;
  const aroundTheSource = 2 * Math.hypot(5, 20);
  const arrival = fire.arrivalTimeAt(across) ?? 0;
  assert.ok(arrival > aroundTheSource - 1 && arrival < aroundTheSource + 3, `${arrival} s`);
});

test("a front slows down where the medium is slow", () => {
  const rod = {
    columns: 11,
    rows: 1,
    cellSize: 1,
    speedAt: (cell: number) => (cell > 5 ? 0.5 : 4),
  };
  const heat = createFront(rod);
  heat.seed(0);
  heat.advance(100);
  assert.equal(heat.arrivalTimeAt(5), 5 / 4);
  assert.equal(heat.arrivalTimeAt(10), 5 / 4 + 5 / 0.5);
});

test("a medium may look its speeds up in itself", () => {
  const rod = {
    columns: 3,
    rows: 1,
    cellSize: 1,
    speeds: [1, 2, 4],
    speedAt(cell: number): number {
      return this.speeds[cell] ?? 0;
    },
  };
  const heat = createFront(rod);
  heat.seed(0);
  heat.advance(9);
  assert.equal(heat.arrivalTimeAt(2), 1 / 2 + 1 / 4);
});

test("a second crack can start later, and each cell belongs to the earlier one", () => {
  const glass = { columns: 101, rows: 1, cellSize: 1, speedAt: () => 1 };
  const crack = createFront(glass);
  crack.seed(0);
  crack.advance(20);
  crack.seed(100);
  crack.seed(3);
  crack.advance(100);
  assert.equal(crack.arrivalTimeAt(3), 3);
  assert.equal(crack.arrivalTimeAt(100), 20);
  assert.equal(crack.arrivalTimeAt(59), 59);
  assert.equal(crack.arrivalTimeAt(61), 59);
});

test("nothing starts in a medium that lets nothing through", () => {
  const water = createFront({ ...pane, speedAt: () => 0 });
  water.seed(middle);
  assert.deepEqual(water.advance(10), []);
  assert.equal(water.arrivalTimeAt(middle), undefined);
});

test("no function is used that computers may round differently", (t) => {
  const exact = new Set(["abs", "ceil", "floor", "max", "min", "sqrt"]);
  const names = Object.getOwnPropertyNames(Math).filter(
    (name) => typeof Reflect.get(Math, name) === "function" && !exact.has(name),
  );
  for (const name of names) {
    t.mock.method(Math, name as "sin", () => assert.fail(`Math.${name} was used`));
  }
  const frost = createFront(pane);
  frost.seed(middle);
  assert.ok(frost.advance(1).length > 1000);
});

test("impossible input is refused", () => {
  for (const broken of [{ columns: 0 }, { rows: 2.5 }, { cellSize: 0 }]) {
    assert.throws(() => createFront({ ...pane, ...broken }), RangeError);
  }
  const frost = createFront(pane);
  assert.throws(() => frost.seed(61 * 61), /no cell 3721/);
  assert.throws(() => frost.arrivalTimeAt(-1), /no cell -1/);
  assert.throws(() => frost.advance(-1), RangeError);
  assert.throws(() => createFront({ ...pane, speedAt: () => -1 }).seed(0), /speed in cell 0 is -1/);
});

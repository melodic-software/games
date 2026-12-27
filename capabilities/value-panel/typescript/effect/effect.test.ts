import assert from "node:assert/strict";
import test from "node:test";

import {
  beginnings,
  bondOf,
  type Clip,
  compare,
  isSeen,
  type Reading,
  showsMore,
} from "../effect.ts";

type Moment = readonly [x: number, aim: number, speed?: number];
const reading: Reading<Moment> = {
  thing: "moth",
  placeOf: ([x]) => [x, 0],
  aimOf: ([, aim]) => [aim, 0],
  factOf: ([, , speed]) => speed,
};
const clip = (moments: Moment[], more: Partial<Clip<Moment>> = {}): Clip<Moment> => ({
  from: 100,
  moments,
  happened: [],
  end: JSON.stringify(moments),
  ...more,
});

test("what a value did is measured only as long as both head for the same goal", () => {
  const old = clip([
    [0, 100],
    [1, 100],
    [2, 100],
    [3, 100],
  ]);
  const now = clip([
    [0, 100],
    [2, 100],
    [4, 101],
    [30, -50],
  ]);
  const effect = compare([old, now], reading);
  assert.deepEqual(effect.parted, { at: 3, isInNew: false });
  assert.equal(effect.widest.gap, 27);
  assert.equal(
    compare([old, now.moments.length ? clip([...now.moments.slice(0, 3), [5, 100]]) : now], reading)
      .parted,
    undefined,
    "a goal a little beside is the same goal",
  );
});

test("what happens to the thing in only one of the two parts them, and what happens to others does not", () => {
  const still = clip([
    [0, 9],
    [0, 9],
    [0, 9],
  ]);
  const cut = { tick: 102, kind: "cut", thing: "moth" };
  const other = { tick: 101, kind: "cut", thing: "beetle" };
  const effect = compare([still, { ...still, happened: [other, cut] }], reading);
  assert.deepEqual(effect.parted, { at: 2, event: cut, isInNew: true });
  assert.deepEqual(effect.onlyNew, [other, cut]);
  assert.equal(
    compare(
      [
        { ...still, happened: [cut] },
        { ...still, happened: [{ ...cut, tick: 101 }] },
      ],
      reading,
    ).parted,
    undefined,
    "a little earlier is still the same",
  );
  assert.equal(
    compare([still, { ...still, happened: [cut] }], reading, () => true).parted,
    undefined,
    "small things part nobody",
  );
});

test("the largest amount counts, below zero as well, and the same end is known", () => {
  const old = clip([
    [0, 9, 10],
    [0, 9, -150],
    [0, 9, 20],
  ]);
  const now = clip([
    [0, 9, 10],
    [0, 9, 273],
    [0, 9, 20],
  ]);
  assert.deepEqual(compare([old, now], reading).most, { old: -150, now: 273 });
  assert.equal(compare([old, now], reading).isSame, false);
  assert.equal(compare([old, old], reading).isSame, true);
});

const speeds = (...all: readonly number[]): Clip<Moment> => clip(all.map((speed) => [0, 9, speed]));
const rising: Reading<Moment> = { ...reading, isPeak: true };

test("what both began with is no doing of the value", () => {
  const effect = compare([speeds(146, 147, 148, 150), speeds(146, 120, 80, 82)], rising);
  assert.deepEqual([effect.most, effect.mostBy], [{ old: 150, now: 82 }, "most"]);
  const flight = compare([speeds(0, 1, 2, 0, 0), speeds(0, 1, 2, 3, 0)], rising);
  assert.deepEqual(
    flight.most,
    { old: 2, now: 3 },
    "and not 0, although one of them is down by then",
  );
});

test("two numbers that are the same tell nothing, so the moment counts in which they differ most", () => {
  const [old, now] = [speeds(29, 24, 20, 22), speeds(29, 28, 27, 28)];
  for (const how of [reading, rising]) {
    const { most, mostBy } = compare([old, now], how);
    assert.deepEqual(
      [most, mostBy],
      how === rising ? [{ old: 22, now: 28 }, "most"] : [{ old: 20, now: 27 }, "apart"],
    );
  }
  const same = compare([speeds(29, 24, 20, 29), speeds(29, 28, 27, 29)], rising);
  assert.deepEqual([same.most, same.mostBy], [{ old: 20, now: 27 }, "apart"]);
});

test("once both head for different goals, their numbers say nothing about the value any more", () => {
  const old = clip([
    [0, 100, 5],
    [1, 100, 6],
    [2, 100, 7],
    [3, 100, 90],
  ]);
  const now = clip([
    [0, 100, 5],
    [1, 100, 8],
    [2, -50, 9],
    [3, -50, 300],
  ]);
  assert.deepEqual(compare([old, now], reading).most, { old: 6, now: 8 });
});

test("a search that stops early has seen some of everything, and never leaves the recording", () => {
  const all = beginnings({ oldest: 95, newest: 1000, length: 180, every: 60 });
  assert.deepEqual(
    all.toSorted((a, b) => a - b),
    [120, 180, 240, 300, 360, 420, 480, 540, 600, 660, 720, 780],
  );
  assert.deepEqual(all.slice(0, 4), [780, 600, 420, 240]);
  assert.deepEqual(beginnings({ oldest: 0, newest: 100, length: 180, every: 60 }), []);
});

test("what can be seen comes before what can only be read", () => {
  const still = clip([
    [0, 9, 1],
    [0, 9, 1],
  ]);
  const far = {
    from: 1,
    effect: compare(
      [
        still,
        clip([
          [0, 9, 1],
          [2, 9, 1],
        ]),
      ],
      reading,
    ),
  };
  const fast = {
    from: 2,
    effect: compare(
      [
        still,
        clip([
          [0, 9, 1],
          [0.1, 9, 50],
        ]),
      ],
      reading,
    ),
  };
  assert.equal(showsMore(fast, far, 1), false);
  assert.equal(showsMore(far, fast, 1), true);
  assert.equal(isSeen(fast.effect, 1), true);
  assert.equal(isSeen(compare([still, still], reading), 1), false);
});

test("two changes that lean on each other are found by measuring", () => {
  const measured = (...all: readonly [number, number, number, number]) => {
    const [first, second, firstAfterSecond, secondAfterFirst] = all;
    return bondOf({ first, second, firstAfterSecond, secondAfterFirst }, 0.05);
  };
  assert.deepEqual(measured(2, 3, 2.1, 3.2), { kind: "apart" });
  assert.deepEqual(
    measured(4, 2, 4.5, 0),
    { kind: "stops", by: "first" },
    "no gust, so its pause is nothing",
  );
  assert.deepEqual(measured(4, 4, 0, 0), { kind: "either" });
  assert.deepEqual(measured(4, 0, 6, 5), { kind: "wakes", by: "first" });
  assert.deepEqual(measured(2, 2, 6, 6), { kind: "mixes" });
  assert.deepEqual(measured(0.01, 0.04, 0, 0.02), { kind: "apart" }, "too small for a sentence");
});

test("little is not nothing, and nobody says nothing before everything was looked at", () => {
  const pulls = { first: 400, second: 6, firstAfterSecond: 400, secondAfterFirst: 3 };
  assert.deepEqual(bondOf(pulls), { kind: "apart" }, "3 m beside 400 m is still something");
  const none = { first: 4, second: 2, firstAfterSecond: 4, secondAfterFirst: 0 };
  assert.deepEqual(bondOf(none, 0, true), { kind: "stops", by: "first" });
  assert.notEqual(bondOf(none, 0, false).kind, "stops");
});

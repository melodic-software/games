import assert from "node:assert/strict";
import test from "node:test";

import { CameraShake, type ShakeOffset, startingShake } from "./camera-shake.ts";

const numbersOf = (offset: ShakeOffset): number[] => [
  ...offset.translationMeters,
  offset.pitchRadians,
  offset.rollRadians,
];

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function trainCab(trauma: number, steps: number[], sustained = 0): number[] {
  const shake = new CameraShake(startingShake);
  shake.raiseTrauma(trauma);
  for (const seconds of steps) {
    shake.advance(seconds, sustained);
  }
  return numbersOf(shake.offset(1));
}

function assertClose(actual: number[], expected: number[], tolerance: number): void {
  for (const [index, value] of actual.entries()) {
    const other = expected[index] ?? Number.NaN;
    assert.ok(Math.abs(value - other) <= tolerance, `${index}: ${value} is not ${other}`);
  }
}

test("a slow and a fast display show a train cab shaking the same way", () => {
  for (const sustained of [0, 0.4, 1]) {
    const fast = trainCab(0.7, Array<number>(10).fill(0.01), sustained);
    assertClose(fast, trainCab(0.7, [0.1], sustained), 1e-9);
    assert.ok(fast.some((value) => Math.abs(value) > 1e-4));
  }
});

test("a small jolt during a large one does not calm the camera", () => {
  const both = new CameraShake(startingShake);
  both.raiseTrauma(0.8);
  both.raiseTrauma(0.3);
  both.advance(0.1);
  assert.deepEqual(numbersOf(both.offset(1)), trainCab(0.8, [0.1]));
});

test("half the trauma shakes a quarter as far", () => {
  const steps = [4.03];
  const quarter = trainCab(0.5, steps, 0.5).map((value) => value * 4);
  assertClose(quarter, trainCab(1, steps, 1), 1e-9);
});

test("a rumble builds up while it lasts and dies away after it", () => {
  const strongest = (shake: CameraShake, sustained: number): number => {
    let most = 0;
    for (let image = 0; image < 60; image += 1) {
      shake.advance(1 / 60, sustained);
      most = Math.max(most, ...numbersOf(shake.offset(1)).map(Math.abs));
    }
    return most;
  };
  const shake = new CameraShake(startingShake);
  const during = strongest(shake, 1);
  assert.ok(during > startingShake.translationMeters / 2);
  strongest(shake, 0);
  assert.ok(strongest(shake, 0) < during / 1000);
});

test("no series of jolts moves the camera further than the amplitudes", () => {
  const { translationMeters, pitchRadians, rollRadians } = startingShake;
  const limits = [
    translationMeters,
    translationMeters,
    translationMeters,
    pitchRadians,
    rollRadians,
  ];
  for (let seed = 1; seed <= 50; seed += 1) {
    const random = seededRandom(seed);
    const shake = new CameraShake(startingShake);
    for (let image = 0; image < 200; image += 1) {
      shake.raiseTrauma(random() * 3 - 1);
      shake.advance(random() / 20, random() * 3 - 1);
      for (const [axis, value] of numbersOf(shake.offset(1)).entries()) {
        assert.ok(Math.abs(value) <= (limits[axis] ?? 0), `seed ${seed}, axis ${axis}: ${value}`);
      }
    }
  }
});

test("a person who turned camera motion off sees none of the shake", () => {
  const shake = new CameraShake(startingShake);
  shake.raiseTrauma(1);
  shake.advance(0.03, 1);
  assert.ok(numbersOf(shake.offset(1)).every((value) => value !== 0));
  assert.ok(numbersOf(shake.offset(0)).every((value) => value === 0));
});

test("after a reset the next jolt looks like the first", () => {
  const shake = new CameraShake(startingShake);
  shake.raiseTrauma(1);
  shake.advance(0.37);
  shake.reset();
  assert.ok(numbersOf(shake.offset(1)).every((value) => value === 0));
  shake.raiseTrauma(0.6);
  shake.advance(0.1);
  assert.deepEqual(numbersOf(shake.offset(1)), trainCab(0.6, [0.1]));
});

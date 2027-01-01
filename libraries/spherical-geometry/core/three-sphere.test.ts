import assert from "node:assert/strict";
import test from "node:test";

import {
  aboveGreatSphere,
  advance,
  type Geodesic,
  geodesicDistance,
  geodesicThrough,
} from "./three-sphere.ts";
import type { UnitVector4 } from "./vector.ts";

const universeRadius = 14;
const halfway = Math.PI * universeRadius;

const dot = (a: UnitVector4, b: UnitVector4): number =>
  a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
const antipodeOf = ([x, y, z, w]: UnitVector4): UnitVector4 => [-x, -y, -z, -w];

function assertClose(actual: UnitVector4, expected: UnitVector4, tolerance: number, what = "") {
  const gap = Math.hypot(...actual.map((value, axis) => value - (expected[axis] ?? Number.NaN)));
  assert.ok(gap <= tolerance, `${what} [${actual}] is ${gap} from [${expected}]`);
}

function seededGalaxies(seed: number): () => UnitVector4 {
  let state = seed;
  const coordinate = () => {
    state = (state * 48271) % 2147483647;
    return (2 * state) / 2147483647 - 1;
  };
  return () => {
    const [x, y, z, w] = [coordinate(), coordinate(), coordinate(), coordinate()];
    const length = Math.hypot(x, y, z, w);
    return [x / length, y / length, z / length, w / length];
  };
}

const lightFrom = (source: UnitVector4, towards: UnitVector4): Geodesic =>
  geodesicThrough(source, towards) ?? assert.fail("no single line joins these points");

test("light sent towards a galaxy arrives there after the distance between the two", () => {
  const nextGalaxy = seededGalaxies(1);
  for (let pair = 0; pair < 2000; pair += 1) {
    const [source, target] = [nextGalaxy(), nextGalaxy()];
    const distance = geodesicDistance(source, target, universeRadius);
    const light = advance(lightFrom(source, target), distance, universeRadius);
    assertClose(light.position, target, 1e-13);
  }
});

test("light from one source spreads, meets again at the antipode, and comes home from behind", () => {
  const nextGalaxy = seededGalaxies(2);
  const source = nextGalaxy();
  for (let ray = 0; ray < 200; ray += 1) {
    const light = lightFrom(source, nextGalaxy());
    assertClose(advance(light, halfway, universeRadius).position, antipodeOf(source), 1e-14);
    const home = advance(light, 2 * halfway, universeRadius);
    assertClose(home.position, source, 1e-14);
    assertClose(home.direction, light.direction, 1e-14);
  }
});

test("two rays at an angle are as far apart as the spherical law of cosines says", () => {
  const nextGalaxy = seededGalaxies(3);
  for (let pair = 0; pair < 500; pair += 1) {
    const source = nextGalaxy();
    const [first, second] = [lightFrom(source, nextGalaxy()), lightFrom(source, nextGalaxy())];
    const cosineBetween = dot(first.direction, second.direction);
    const [a, b] = [5, 17];
    const expected = Math.acos(
      Math.cos(a / universeRadius) * Math.cos(b / universeRadius) +
        Math.sin(a / universeRadius) * Math.sin(b / universeRadius) * cosineBetween,
    );
    const apart = geodesicDistance(
      advance(first, a, universeRadius).position,
      advance(second, b, universeRadius).position,
      universeRadius,
    );
    assert.ok(Math.abs(apart - expected * universeRadius) < 1e-12, `${apart}`);
  }
});

test("light keeps to its line over a hundred thousand short steps", () => {
  const nextGalaxy = seededGalaxies(4);
  const start = lightFrom(nextGalaxy(), nextGalaxy());
  const steps = 100_000;
  let light = start;
  for (let step = 0; step < steps; step += 1) {
    light = advance(light, (2 * halfway) / steps, universeRadius);
  }
  assertClose(light.position, start.position, 1e-10);
  assertClose(light.direction, start.direction, 1e-10);
  assert.ok(Math.abs(dot(light.position, light.position) - 1) < 1e-15);
  assert.ok(Math.abs(dot(light.position, light.direction)) < 1e-15);
});

test("light reaches a target a billionth away, and one a billionth beside the antipode", () => {
  const nextGalaxy = seededGalaxies(5);
  for (let pair = 0; pair < 500; pair += 1) {
    const source = nextGalaxy();
    const sideways = lightFrom(source, nextGalaxy());
    for (const angle of [1e-9, Math.PI - 1e-9]) {
      const target = advance(sideways, angle, 1).position;
      const distance = geodesicDistance(source, target, 1);
      assert.ok(Math.abs(distance - angle) < 1e-14, `${distance}, not ${angle}`);
      const light = advance(lightFrom(source, target), distance, 1);
      assertClose(light.position, target, 1e-14, `after ${angle}`);
    }
  }
});

test("no single line joins a point with itself or with its antipode", () => {
  const nextGalaxy = seededGalaxies(6);
  for (let sample = 0; sample < 500; sample += 1) {
    const point = nextGalaxy();
    assert.equal(geodesicThrough(point, point), undefined);
    assert.equal(geodesicThrough(point, antipodeOf(point)), undefined);
  }
});

test("a point above a great sphere is as far from its foot as its altitude, and further from others", () => {
  const foot = [0.6, 0, 0.8] as const;
  const onSphere = aboveGreatSphere(foot, 0, universeRadius);
  assert.deepEqual(onSphere, [0.6, 0, 0.8, 0]);
  for (const altitude of [-3, 0.001, 12]) {
    const point = aboveGreatSphere(foot, altitude, universeRadius);
    assert.equal(Math.sign(point[3]), Math.sign(altitude));
    const toFoot = geodesicDistance(point, onSphere, universeRadius);
    assert.ok(Math.abs(toFoot - Math.abs(altitude)) < 1e-14, `${toFoot}`);
    const beside = advance(lightFrom(onSphere, [0, 1, 0, 0]), 0.1, universeRadius).position;
    assert.ok(geodesicDistance(point, beside, universeRadius) > toFoot);
  }
});

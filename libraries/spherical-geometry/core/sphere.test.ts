import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { greatCircleDistance, initialHeading, move, type Pose, turn } from "./sphere.ts";
import type { UnitVector3 } from "./vector.ts";

const orangeRadius = 0.04;
const earthRadius = 6371;
const { PI, sin, cos, atan2, asin, sqrt } = Math;

const northFromEquator: Pose = { position: [1, 0, 0], heading: [0, 0, 1] };
const east: UnitVector3 = [0, 1, 0];
const northPole: UnitVector3 = [0, 0, 1];

const dot = (a: UnitVector3, b: UnitVector3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

function assertClose(actual: UnitVector3, expected: UnitVector3, tolerance: number, what = "") {
  const gap = Math.hypot(...actual.map((value, axis) => value - (expected[axis] ?? Number.NaN)));
  assert.ok(gap <= tolerance, `${what} [${actual}] is ${gap} from [${expected}]`);
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}

interface Place {
  readonly latitude: number;
  readonly longitude: number;
}

const randomPlace = (random: () => number): Place => ({
  latitude: asin(2 * random() - 1),
  longitude: 2 * PI * random() - PI,
});
const positionOf = ({ latitude, longitude }: Place): UnitVector3 => [
  cos(latitude) * cos(longitude),
  cos(latitude) * sin(longitude),
  sin(latitude),
];
const northAt = ({ latitude, longitude }: Place): UnitVector3 => [
  -sin(latitude) * cos(longitude),
  -sin(latitude) * sin(longitude),
  cos(latitude),
];

test("distances agree with the haversine formula for places on Earth", () => {
  const random = seededRandom(7);
  for (let pair = 0; pair < 2000; pair += 1) {
    const [from, to] = [randomPlace(random), randomPlace(random)];
    const haversine =
      sin((to.latitude - from.latitude) / 2) ** 2 +
      cos(from.latitude) * cos(to.latitude) * sin((to.longitude - from.longitude) / 2) ** 2;
    const expected = 2 * earthRadius * atan2(sqrt(haversine), sqrt(1 - haversine));
    const distance = greatCircleDistance(positionOf(from), positionOf(to), earthRadius);
    assert.ok(Math.abs(distance - expected) < 1e-7, `${distance} km, not ${expected} km`);
  }
});

test("a turn from north by the bearing of navigation leads along the great circle", () => {
  const random = seededRandom(11);
  for (let pair = 0; pair < 2000; pair += 1) {
    const [from, to] = [randomPlace(random), randomPlace(random)];
    const eastward = to.longitude - from.longitude;
    const bearing = atan2(
      sin(eastward) * cos(to.latitude),
      cos(from.latitude) * sin(to.latitude) - sin(from.latitude) * cos(to.latitude) * cos(eastward),
    );
    const facing = turn({ position: positionOf(from), heading: northAt(from) }, bearing);
    const heading = initialHeading(positionOf(from), positionOf(to)) ?? assert.fail("no heading");
    assertClose(heading, facing.heading, 1e-12, "heading");
    const distance = greatCircleDistance(positionOf(from), positionOf(to), earthRadius);
    const arrival = move(facing, { forward: distance, right: 0 }, earthRadius);
    assertClose(arrival.position, positionOf(to), 1e-12, "arrival");
  }
});

test("an ant is back with the same heading after one circumference of an orange, in any direction", () => {
  const steps = 1000;
  for (const [forward, right] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0.6, -0.8],
  ] as const) {
    const stride = (2 * PI * orangeRadius) / steps;
    let ant = northFromEquator;
    for (let step = 0; step < steps; step += 1) {
      ant = move(ant, { forward: forward * stride, right: right * stride }, orangeRadius);
    }
    assertClose(ant.position, northFromEquator.position, 1e-12, "position");
    assertClose(ant.heading, northFromEquator.heading, 1e-12, "heading");
  }
});

test("the right of somebody who faces north is east, seen from outside", () => {
  const quarter = (PI / 2) * earthRadius;
  assertClose(turn(northFromEquator, PI / 2).heading, east, 1e-15);
  const sidestep = move(northFromEquator, { forward: 0, right: quarter }, earthRadius);
  assertClose(sidestep.position, east, 1e-15);
  assertClose(sidestep.heading, northPole, 1e-15);
});

test("a walk around an eighth of an orange, without a turn, comes home with the heading turned by 90 degrees", () => {
  const quarter = (PI / 2) * orangeRadius;
  const toPole = move(northFromEquator, { forward: quarter, right: 0 }, orangeRadius);
  assertClose(toPole.position, northPole, 1e-15, "pole");
  const backAtEquator = move(toPole, { forward: 0, right: quarter }, orangeRadius);
  assertClose(backAtEquator.position, east, 1e-15, "equator");
  const home = move(backAtEquator, { forward: -quarter, right: 0 }, orangeRadius);
  assertClose(home.position, northFromEquator.position, 1e-15, "home");
  assertClose(home.heading, east, 1e-15, "heading");
});

test("distances of a billionth stay exact beside a place and beside its antipode", () => {
  for (const gap of [1e-9, 1e-12, 1e-15]) {
    const nearby: UnitVector3 = [1, gap, 0];
    assert.equal(greatCircleDistance([1, 0, 0], nearby, 1), gap);
    const fromAntipode = PI - greatCircleDistance([-1, 0, 0], nearby, 1);
    assert.ok(Math.abs(fromAntipode - gap) < 1e-15, `${fromAntipode}, not ${gap}`);
  }
});

test("equal and opposite places have no heading between them, and the nearest others have one", () => {
  const random = seededRandom(3);
  for (let sample = 0; sample < 500; sample += 1) {
    const place = randomPlace(random);
    const position = positionOf(place);
    const [x, y, z] = position;
    assert.equal(initialHeading(position, position), undefined);
    assert.equal(initialHeading(position, [-x, -y, -z]), undefined);
    const north = northAt(place);
    const nearby = move({ position, heading: north }, { forward: 1e-9, right: 0 }, 1).position;
    const heading = initialHeading(position, nearby) ?? assert.fail("no heading");
    assertClose(heading, north, 1e-6);
    assert.ok(Math.abs(dot(heading, position)) < 1e-15, "the heading leaves the surface");
  }
});

test("positions rounded to 32 bits keep their distances, and still have no heading to themselves", () => {
  const random = seededRandom(13);
  const rounded = ([x, y, z]: UnitVector3): UnitVector3 => [
    Math.fround(x),
    Math.fround(y),
    Math.fround(z),
  ];
  for (let sample = 0; sample < 500; sample += 1) {
    const position = rounded(positionOf(randomPlace(random)));
    const [x, y, z] = position;
    const antipode: UnitVector3 = [-x, -y, -z];
    assert.equal(initialHeading(position, position), undefined);
    assert.equal(initialHeading(position, antipode), undefined);
    const doubled: UnitVector3 = [2 * x, 2 * y, 2 * z];
    assert.ok(greatCircleDistance(position, doubled, 1) < 1e-15);
    const target = rounded(positionOf(randomPlace(random)));
    const heading = initialHeading(position, target) ?? assert.fail("no heading");
    assert.ok(Math.abs(dot(heading, position)) < 1e-15, "the heading leaves the surface");
  }
});

test("a pose stays a unit position with a unit heading along the surface over a long random walk", () => {
  const random = seededRandom(5);
  let ant = northFromEquator;
  for (let step = 0; step < 100_000; step += 1) {
    const displacement = { forward: random() - 0.5, right: random() - 0.5 };
    ant = turn(move(ant, displacement, 3), random() - 0.5);
  }
  assert.ok(Math.abs(dot(ant.position, ant.position) - 1) < 1e-15);
  assert.ok(Math.abs(dot(ant.heading, ant.heading) - 1) < 1e-15);
  assert.ok(Math.abs(dot(ant.position, ant.heading)) < 1e-15);
});

test("the smallest movement counts, and none changes nothing", () => {
  const moved = move(northFromEquator, { forward: 1e-12, right: 0 }, 1);
  assert.equal(moved.position[2], 1e-12);
  assert.deepEqual(move(northFromEquator, { forward: 0, right: 0 }, 1), northFromEquator);
});

test("with trigonometry handed in, the engine's own is never asked, so every digit is fixed", () => {
  const engine = (["sin", "cos", "tan", "asin", "acos", "atan2", "hypot"] as const).map((name) =>
    mock.method(Math, name, () => assert.fail(`Math.${name} was asked`)),
  );
  try {
    const threeFourFive = { sin: () => 0.6, cos: () => 0.8, atan2: () => 0.25 };
    assert.deepEqual(move(northFromEquator, { forward: 1, right: 0 }, 1, threeFourFive), {
      position: [0.8, 0, 0.6],
      heading: [-0.6, 0, 0.8],
    });
    assert.deepEqual(turn(northFromEquator, 1, threeFourFive).heading, [0, 0.6, 0.8]);
    assert.equal(greatCircleDistance([1, 0, 0], [0, 1, 0], 10, threeFourFive), 5);
  } finally {
    for (const method of engine) {
      method.mock.restore();
    }
  }
});

import assert from "node:assert/strict";
import test from "node:test";

import {
  type ClosestApproach,
  defaultPredictionSettings,
  predictClosestApproaches,
  type RelativeMotion,
} from "./index.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

interface Vector {
  readonly x: number;
  readonly y: number;
}
interface Ship {
  readonly start: Vector;
  readonly velocity: Vector;
}

const isNear = (actual: number, expected: number, tolerance: number): boolean =>
  Math.abs(actual - expected) <= tolerance;
const only = <Body>(approaches: readonly ClosestApproach<Body>[]): ClosestApproach<Body> => {
  const [approach, ...others] = approaches;
  assert.ok(approach !== undefined && others.length === 0, `${approaches.length} approaches`);
  return approach;
};

const positionOf = ({ start, velocity }: Ship, seconds: number): Vector => ({
  x: start.x + velocity.x * seconds,
  y: start.y + velocity.y * seconds,
});
const shipsWithin = (hulls: number): RelativeMotion<Ship> => ({
  separationAt(ship, seconds) {
    const { x, y } = positionOf(ship, seconds);
    return Math.hypot(x, y) - hulls;
  },
  bearingAt(ship, seconds) {
    const { x, y } = positionOf(ship, seconds);
    return Math.atan2(x, y);
  },
});
const atSea = {
  lookAheadSeconds: 1200,
  stepSeconds: 10,
  separationMinimum: 400,
  bearingLeadSeconds: 60,
};

test("a ball that rolls from behind at 4 m/s from 6 m arrives after 1.5 s", () => {
  const ball: Ship = { start: { x: 0, y: -6 }, velocity: { x: 0, y: 4 } };
  const { seconds, separation, bearing } = only(predictClosestApproaches([ball], shipsWithin(0)));
  assert.ok(isNear(seconds, 1.5, 1e-3), `${seconds} s`);
  assert.ok(isNear(separation, 0, 1e-2));
  assert.ok(isNear(Math.abs(bearing), Math.PI, 1e-6), `bearing ${bearing}`);
});

test("ships on straight courses collide when the solved equation of their courses says so", () => {
  const random = mulberry32(20270101);
  const between = (low: number, high: number): number => low + random() * (high - low);
  const hulls = 150;
  let collisions = 0;
  let nearMisses = 0;
  for (let round = 0; round < 2000; round += 1) {
    const from = between(-Math.PI, Math.PI);
    const range = between(1000, 8000);
    const start = { x: range * Math.sin(from), y: range * Math.cos(from) };
    const speed = between(2, 12);
    const aimedPast = between(-700, 700);
    const course = from + Math.PI + Math.asin(aimedPast / range);
    const ship = { start, velocity: { x: speed * Math.sin(course), y: speed * Math.cos(course) } };
    const missDistance = Math.abs(aimedPast);
    const untilClosest = Math.sqrt(range ** 2 - missDistance ** 2) / speed;
    const isCollision = missDistance < hulls;
    const expected = isCollision
      ? untilClosest - Math.sqrt(hulls ** 2 - missDistance ** 2) / speed
      : untilClosest;
    if (Math.abs(untilClosest - atSea.lookAheadSeconds) < 400) {
      continue;
    }
    const [approach] = predictClosestApproaches([ship], shipsWithin(hulls), atSea);
    const isReported =
      untilClosest < atSea.lookAheadSeconds && missDistance - hulls < atSea.separationMinimum;
    assert.equal(approach !== undefined, isReported, `round ${round}`);
    if (approach !== undefined) {
      assert.ok(isNear(approach.seconds, expected, 0.1), `${approach.seconds}, not ${expected}`);
      assert.ok(isNear(approach.separation, Math.max(0, missDistance - hulls), 0.01));
      collisions += Number(isCollision);
      nearMisses += Number(!isCollision);
    }
  }
  assert.ok(collisions > 100 && nearMisses > 100, `${collisions} and ${nearMisses}`);
});

test("a body that passes between two samples is still found", () => {
  const train: Ship = { start: { x: -50.5, y: 1 }, velocity: { x: 100, y: 0 } };
  const { seconds, separation } = only(
    predictClosestApproaches([train], shipsWithin(1.1), {
      ...defaultPredictionSettings,
      stepSeconds: 0.1,
    }),
  );
  assert.equal(separation, 0);
  assert.ok(isNear(seconds, (50.5 - Math.sqrt(1.1 ** 2 - 1)) / 100, 1e-4), `${seconds} s`);
});

test("a short collision is not lost to a later near miss that the samples show closer", () => {
  const separations: RelativeMotion<string> = {
    separationAt: (_, seconds) =>
      Math.min(30 * Math.abs(seconds - 0.51) - 0.1, Math.abs(seconds - 1.2) + 0.15),
    bearingAt: () => 0,
  };
  const { seconds, separation } = only(predictClosestApproaches(["pendulum"], separations));
  assert.equal(separation, 0);
  assert.ok(isNear(seconds, 0.51 - 0.1 / 30, 1e-4), `${seconds} s`);
});

test("of two near misses the closer one is reported, even when it is the earlier one", () => {
  const swing: RelativeMotion<string> = {
    separationAt: (_, seconds) =>
      Math.min(Math.abs(seconds - 0.5) + 0.2, Math.abs(seconds - 1.2) + 0.4),
    bearingAt: () => 0,
  };
  const { seconds, separation } = only(predictClosestApproaches(["pendulum"], swing));
  assert.ok(isNear(seconds, 0.5, 1e-4) && isNear(separation, 0.2, 1e-4), `${seconds} s`);
});

test("a model train on a circular track arrives along the track, and its bearing is read before that", () => {
  const radius = 5;
  const speed = 4;
  const startAngle = 1;
  const reach = 0.5;
  const angleAt = (seconds: number): number => startAngle - (speed / radius) * seconds;
  const placeAt = (seconds: number): Vector => ({
    x: radius - radius * Math.cos(angleAt(seconds)),
    y: radius * Math.sin(angleAt(seconds)),
  });
  const track: RelativeMotion<string> = {
    separationAt(_, seconds) {
      const { x, y } = placeAt(seconds);
      return Math.hypot(x, y) - reach;
    },
    bearingAt(_, seconds) {
      const { x, y } = placeAt(seconds);
      return Math.atan2(x, y);
    },
  };
  const { seconds, bearing } = only(predictClosestApproaches(["train"], track));
  const contactAngle = 2 * Math.asin(reach / 2 / radius);
  assert.ok(isNear(seconds, ((startAngle - contactAngle) * radius) / speed, 1e-4));
  const leadAngle = contactAngle + (speed / radius) * defaultPredictionSettings.bearingLeadSeconds;
  assert.ok(isNear(bearing, leadAngle / 2, 1e-4), `bearing ${bearing}`);
});

test("the soonest approach comes first", () => {
  const shipFrom = (distance: number): Ship => ({
    start: { x: 0, y: distance },
    velocity: { x: 0, y: -10 },
  });
  const ships = [3000, 1000, 2000].map(shipFrom);
  const approaches = predictClosestApproaches(ships, shipsWithin(100), atSea);
  assert.deepEqual(
    approaches.map(({ body }) => body.start.y),
    [1000, 2000, 3000],
  );
});

test("a drone behind a closed gate counts only from the moment when the gate opens", () => {
  const openAfter = 0.8;
  const gate: RelativeMotion<string> = {
    separationAt: (_, seconds) =>
      seconds < openAfter ? Number.POSITIVE_INFINITY : Math.abs(seconds - 0.5),
    bearingAt: () => 0,
  };
  const { seconds, separation } = only(predictClosestApproaches(["drone"], gate));
  assert.ok(isNear(seconds, openAfter, 1e-3), `${seconds} s`);
  assert.ok(isNear(separation, 0.3, 1e-3));
});

test("a step of no length is refused instead of searched forever", () => {
  const settings = { ...defaultPredictionSettings, stepSeconds: 0 };
  assert.throws(() => predictClosestApproaches([], shipsWithin(0), settings), RangeError);
});

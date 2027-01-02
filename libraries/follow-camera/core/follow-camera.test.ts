import assert from "node:assert/strict";
import test from "node:test";

import {
  type CameraPose,
  FollowCamera,
  type FollowSettings,
  type Subject,
  startingFollow,
} from "./follow-camera.ts";
import type { Point, SampleHeight } from "./line-of-sight.ts";

const lawn: SampleHeight = () => 0;
const gardenWall: SampleHeight = (_x, z) => (z > 4 && z < 7 ? 5 : 0);
const cat: Subject = { aimPoint: [0, 0.25, 0], velocity: [0, 0, -1] };
const closeSampling: FollowSettings = {
  ...startingFollow,
  lineOfSight: { ...startingFollow.lineOfSight, clearanceMeters: 0.1, sampleSpacingMeters: 0.01 },
};

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function isBlocked(from: Point, to: Point, heightAt: SampleHeight): boolean {
  return Array.from({ length: 2000 }, (_, step) => step / 2000).some((share) => {
    const [x, y, z] = from.map((start, axis) => start + ((to[axis] ?? 0) - start) * share);
    return heightAt(x ?? 0, z ?? 0) > (y ?? 0);
  });
}

const lowered = ([x, y, z]: Point, meters: number): Point => [x, y - meters, z];
const gapBetween = (one: Point, other: Point): number =>
  Math.hypot(...one.map((value, axis) => value - (other[axis] ?? 0)));

function assertSamePose(actual: CameraPose, expected: CameraPose, tolerance: number): void {
  for (const end of ["position", "target"] as const) {
    const gap = gapBetween(actual[end], expected[end]);
    assert.ok(gap <= tolerance, `${end} is ${gap} m away`);
  }
}

function track(
  route: (time: number) => Subject,
  steps: readonly number[],
  camera = new FollowCamera(startingFollow),
): CameraPose {
  let time = 0;
  let pose = camera.follow(route(0), lawn, 0);
  for (const seconds of steps) {
    time += seconds;
    pose = camera.follow(route(time), lawn, seconds);
  }
  return pose;
}

const evenly = (images: number, seconds: number): number[] =>
  Array<number>(images).fill(seconds / images);

const tractor =
  (speed: number) =>
  (time: number): Subject => ({ aimPoint: [time * speed, 1, 0], velocity: [speed, 0, 0] });

test("the camera rises just enough to see a cat behind a garden wall", () => {
  const { position, isOccluded } = new FollowCamera(closeSampling).follow(cat, gardenWall, 0);
  assert.equal(isOccluded, false);
  assert.equal(isBlocked(position, cat.aimPoint, gardenWall), false);
  assert.equal(isBlocked(lowered(position, 0.15), cat.aimPoint, gardenWall), true);
});

test("on a flat lawn the camera stays at its own distance and height", () => {
  const { position, target, isOccluded } = new FollowCamera(startingFollow).follow(cat, lawn, 0);
  const expected: CameraPose = {
    position: [0, 0.25 + startingFollow.heightMeters, startingFollow.distanceMeters],
    target: [0, 0.25, -5.3],
    isOccluded: false,
  };
  assertSamePose({ position, target, isOccluded }, expected, 1e-9);
  assert.equal(isOccluded, false);
});

test("a wall too high to look over is reported, and the camera stops at its highest rise", () => {
  const tower: SampleHeight = (_x, z) => (z > 2 && z < 6 ? 30 : 0);
  const { position, isOccluded } = new FollowCamera(startingFollow).follow(cat, tower, 0);
  assert.equal(isOccluded, true);
  const { heightMeters, lineOfSight } = startingFollow;
  assert.equal(position[1], cat.aimPoint[1] + heightMeters + lineOfSight.maximumRiseMeters);
});

test("the camera never sinks into the ground on any walk over rough hills", () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const random = seededRandom(seed);
    const [steepness, width] = [2 + random() * 12, 3 + random() * 9];
    const hills: SampleHeight = (x, z) => steepness * Math.sin(x / width) * Math.cos(z / width);
    const camera = new FollowCamera(startingFollow);
    let [x, z, course] = [0, 0, random() * 6];
    for (let image = 0; image < 300; image += 1) {
      const [seconds, speed] = [random() / 15, random() * 20];
      course += random() - 0.5;
      const velocity: Point = [Math.sin(course) * speed, 0, Math.cos(course) * speed];
      x += velocity[0] * seconds;
      z += velocity[2] * seconds;
      const subject = { aimPoint: [x, hills(x, z) + 1, z] as const, velocity };
      const { position } = camera.follow(subject, hills, seconds);
      const gap = position[1] - hills(position[0], position[2]);
      const least = startingFollow.lineOfSight.clearanceMeters - 1e-9;
      assert.ok(gap >= least, `seed ${seed}, image ${image}: ${gap} m above ground`);
    }
  }
});

test("the camera rises quickly before a wall and sinks slowly after it", () => {
  const camera = new FollowCamera(startingFollow);
  const heightAfter = (heightAt: SampleHeight, seconds: number): number => {
    let height = 0;
    for (let image = 0; image < seconds * 100; image += 1) {
      height = camera.follow(cat, heightAt, 0.01).position[1];
    }
    return height;
  };
  const low = heightAfter(lawn, 1);
  const risen = heightAfter(gardenWall, 0.5) - low;
  const full = heightAfter(gardenWall, 5) - low;
  const left = heightAfter(lawn, 0.5) - low;
  assert.ok(risen > full * 0.9, `${risen} of ${full} after half a second`);
  assert.ok(left > full * 0.4, `${left} of ${full} left after half a second`);
  assert.ok(heightAfter(lawn, 8) - low < 0.01);
});

test("a wall that comes back while the camera sinks makes it rise at once", () => {
  const camera = new FollowCamera({
    ...startingFollow,
    damping: { positionRate: 1e6, targetRate: 1e6 },
  });
  camera.follow(cat, gardenWall, 0);
  const sinking = camera.follow(cat, lawn, 0.1).position[1];
  const rising = camera.follow(cat, gardenWall, 0.1).position[1];
  assert.ok(rising > sinking, `fell from ${sinking} m to ${rising} m`);
});

test("uneven images do not shake the view of a tractor on a straight road", () => {
  const random = seededRandom(7);
  const parts = Array.from({ length: 80 }, () => 0.2 + random());
  const sum = parts.reduce((total, part) => total + part, 0);
  const uneven = parts.map((part) => (part / sum) * 2);
  assertSamePose(track(tractor(12), uneven), track(tractor(12), evenly(240, 2)), 1e-9);
});

test("a slow and a fast display follow a tractor through a bend alike", () => {
  const bend = (time: number): Subject => ({
    aimPoint: [10 * Math.sin(time), 1, 10 * Math.cos(time)],
    velocity: [10 * Math.cos(time), 0, -10 * Math.sin(time)],
  });
  const [slow, fast] = [track(bend, evenly(30, 1)), track(bend, evenly(120, 1))];
  assertSamePose(slow, fast, startingFollow.distanceMeters * 0.01);
});

test("after a cut the camera is at once where a new camera would be", () => {
  const camera = new FollowCamera(startingFollow);
  track(tractor(12), evenly(60, 1), camera);
  const elsewhere: Subject = { aimPoint: [500, 3, -80], velocity: [0, 0, 4] };
  const glided = camera.follow(elsewhere, gardenWall, 1 / 60);
  camera.cut();
  const placed = camera.follow(elsewhere, gardenWall, 1 / 60);
  const fresh = new FollowCamera(startingFollow).follow(elsewhere, gardenWall, 1 / 60);
  assertSamePose(placed, fresh, 1e-9);
  assert.ok(gapBetween(glided.position, fresh.position) > 1);
});

test("a cut to a resting subject forgets the last shot and starts behind the way it faces", () => {
  const resting: Subject = { aimPoint: [500, 1, 0], velocity: [0, 0, 0] };
  const trembling: Subject = { ...resting, velocity: [0, 0, 0.01] };
  const camera = new FollowCamera(startingFollow);
  track(tractor(12), evenly(60, 1), camera);
  camera.cut();
  const fresh = new FollowCamera(startingFollow).follow(resting, lawn, 0);
  assertSamePose(camera.follow(resting, lawn, 0), fresh, 1e-9);
  camera.cut([-3, 0, 0]);
  const { position, target } = camera.follow(trembling, lawn, 1 / 60);
  assert.ok(gapBetween(position, [507.5, 6.4, 0]) < 0.01);
  assert.ok(target[0] < 500);
});

test("the camera comes around behind a subject that turns, with a delay and the short way", () => {
  const camera = new FollowCamera(startingFollow);
  const heading = (degrees: number): Subject => {
    const radians = (degrees * Math.PI) / 180;
    return { aimPoint: [0, 1, 0], velocity: [Math.sin(radians) * 5, 0, Math.cos(radians) * 5] };
  };
  camera.follow(heading(170), lawn, 0);
  const sides: number[] = [];
  const angles: number[] = [];
  for (let image = 0; image < 600; image += 1) {
    const [x, , z] = camera.follow(heading(-170), lawn, 0.01).position;
    sides.push(z);
    angles.push((Math.atan2(-x, -z) * 180) / Math.PI);
  }
  assert.ok(Math.min(...sides) > 0, "the camera went around the front");
  assert.ok((angles[9] ?? 0) > 170, "the camera turned at once");
  assert.ok(Math.abs((angles.at(-1) ?? 0) + 170) < 0.1);
});

test("a subject that stands still or only trembles keeps the camera behind its last course", () => {
  const camera = new FollowCamera(startingFollow);
  const east = camera.follow(tractor(5)(0), lawn, 0);
  const random = seededRandom(3);
  let pose = camera.follow({ ...tractor(5)(0), velocity: [0, 0, 0] }, lawn, 1);
  for (let image = 0; image < 120; image += 1) {
    const velocity: Point = [(random() - 0.5) / 50, 0, (random() - 0.5) / 50];
    pose = camera.follow({ ...tractor(5)(0), velocity }, lawn, 1 / 60);
  }
  assert.ok(gapBetween(pose.position, east.position) < 0.1);
});

test("without a speed threshold the camera still rests behind a resting subject", () => {
  const camera = new FollowCamera({
    ...startingFollow,
    heading: { ...startingFollow.heading, fullRateSpeed: 0 },
  });
  const moving = tractor(5)(0);
  const east = camera.follow(moving, lawn, 0);
  const resting = camera.follow({ ...moving, velocity: [0, 0, 0] }, lawn, 1);
  assert.ok(gapBetween(resting.position, east.position) < 1e-9);
});

test("the camera swings out sideways in a sharp turn, but never beyond its limit", () => {
  const stiff: FollowSettings = {
    ...startingFollow,
    heading: { rate: 1e6, fullRateSpeed: 1 },
    damping: { positionRate: 1e6, targetRate: 1e6 },
  };
  const sidewaysAt = (speed: number): number => {
    const camera = new FollowCamera(stiff);
    camera.follow({ aimPoint: [0, 1, 0], velocity: [0, 0, speed] }, lawn, 0);
    const pose = track(
      (time) => ({ aimPoint: [time * speed, 1, 0], velocity: [0, 0, speed] }),
      evenly(200, 2),
      camera,
    );
    return 2 * speed - pose.position[0];
  };
  const { limitMeters } = startingFollow.lateralLag;
  assert.ok(sidewaysAt(2) > 0.4);
  assert.ok(sidewaysAt(6) > sidewaysAt(2));
  assert.ok(sidewaysAt(200) > limitMeters * 0.99);
  assert.ok(sidewaysAt(200) < limitMeters + 0.01);
});

test("the camera looks further ahead of a faster subject, up to a limit", () => {
  const leadAt = (speed: number): number =>
    new FollowCamera(startingFollow).follow(tractor(speed)(0), lawn, 0).target[0];
  assert.ok(Math.abs(leadAt(10) - 8) < 1e-9);
  assert.ok(Math.abs(leadAt(20) - 11) < 1e-9);
  assert.ok(Math.abs(leadAt(300) - 13) < 1e-9);
});

import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import { type Capsule, hazySunlight } from "@melodic-software/capsule-shadows";

import type { LitFloor } from "./fixtures/shadows.ts";

const { inBrowser, openPage } = await onScreen(import.meta.dirname, { webGpu: true });
const width = 128;
const height = 64;
const pixelsPerMeter = 16;
const sharp = { minWidth: 0.01, angularDiameterOfLight: 0 };
const straightUp = { x: 0, y: 1, z: 0 };

async function openFixture(t: TestContext, backend: string): Promise<Page> {
  const page = await openPage(t, {
    width: 320,
    height: 240,
    page: `fixtures/shadows.html?backend=${backend}`,
  });
  await page.waitForFunction(() => Reflect.has(globalThis, "fixture"));
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "fixture").backend), backend);
  return page;
}

interface Place {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const floorAt = (pixel: number): Place => ({
  x: ((pixel % width) + 0.5 - width / 2) / pixelsPerMeter,
  y: 0,
  z: (Math.floor(pixel / width) + 0.5 - height / 2) / pixelsPerMeter,
});

async function visibilityOnFloor(page: Page, floor: LitFloor): Promise<number[]> {
  const pixels: number[] = await page.evaluate(
    (given) => Reflect.get(globalThis, "fixture").drawFloor(given),
    floor,
  );
  return pixels.filter((_, index) => index % 4 === 0).map((value) => value / 255);
}

const along = (visible: readonly number[], z: number): { x: number; visible: number }[] =>
  visible.flatMap((value, pixel) =>
    Math.abs(floorAt(pixel).z - z) < 0.5 / pixelsPerMeter
      ? [{ x: floorAt(pixel).x, visible: value }]
      : [],
  );

const dot = (a: Place, b: Place): number => a.x * b.x + a.y * b.y + a.z * b.z;

function clearanceOfRay(capsule: Capsule, from: Place, toLight: Place): number {
  let least = Number.POSITIVE_INFINITY;
  for (let step = 0; step <= 400; step += 1) {
    const share = step / 400;
    const mix = (a: number, b: number): number => a + (b - a) * share;
    const ball = {
      x: mix(capsule.start.x, capsule.end.x) - from.x,
      y: mix(capsule.start.y, capsule.end.y) - from.y,
      z: mix(capsule.start.z, capsule.end.z) - from.z,
    };
    const ahead = Math.max(0, dot(ball, toLight));
    const aside = Math.sqrt(
      Math.max(0, dot(ball, ball) - 2 * ahead * dot(ball, toLight) + ahead ** 2),
    );
    least = Math.min(least, aside - mix(capsule.startRadius, capsule.endRadius));
  }
  return least;
}

const distanceTo = (capsule: Capsule, from: Place): number =>
  clearanceOfRay(capsule, from, { x: 0, y: 0, z: 0 });

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

const post: Capsule = {
  start: { x: 0, y: 0, z: 0 },
  startRadius: 0.15,
  end: { x: 0, y: 2, z: 0 },
  endRadius: 0.15,
};

for (const backend of ["webgpu", "webgl"]) {
  test(
    `a place is dark exactly where the way to the light is blocked, with ${backend}`,
    inBrowser,
    async (t) => {
      const page = await openFixture(t, backend);
      const random = seededRandom(21);
      const between = (least: number, most: number): number => least + random() * (most - least);
      const joint = (): Place => ({ x: between(-3, 3), y: between(-1, 2), z: between(-1.5, 1.5) });
      const counted = { dark: 0, lit: 0 };
      for (let round = 0; round < 24; round += 1) {
        const capsules = Array.from({ length: 1 + (round % 3) }, () => ({
          start: joint(),
          startRadius: between(0.1, 0.7),
          end: joint(),
          endRadius: between(0.1, 0.7),
        }));
        const raw = { x: between(-1, 1), y: between(-1, 1), z: between(-1, 1) };
        const size = Math.sqrt(dot(raw, raw));
        const directionToLight = { x: raw.x / size, y: raw.y / size, z: raw.z / size };
        const floor = { capsules, directionToLight, penumbra: sharp };
        const visible = await visibilityOnFloor(page, floor);
        visible.forEach((value, pixel) => {
          if (capsules.some((one) => distanceTo(one, floorAt(pixel)) < 0)) {
            return;
          }
          const clearance = Math.min(
            ...capsules.map((one) => clearanceOfRay(one, floorAt(pixel), directionToLight)),
          );
          const about = JSON.stringify({ floor, place: floorAt(pixel), clearance, value });
          if (clearance > 0.005) {
            counted.lit += 1;
            assert.equal(value, 1, about);
          } else if (clearance < -0.02) {
            counted.dark += 1;
            assert.equal(value, 0, about);
          }
        });
      }
      assert.ok(Math.min(counted.dark, counted.lit) > 10_000, JSON.stringify(counted));
    },
  );

  test(
    `the shadow of a post has the length of the post at 45 degrees, and a softer far end, with ${backend}`,
    inBrowser,
    async (t) => {
      const page = await openFixture(t, backend);
      const directionToLight = { x: -Math.SQRT1_2, y: Math.SQRT1_2, z: 0 };
      const penumbra = { minWidth: 0.02, angularDiameterOfLight: 0.12 };
      const visible = await visibilityOnFloor(page, {
        capsules: [post],
        directionToLight,
        penumbra,
      });
      const shadow = along(visible, 1 / 32).filter((spot) => spot.visible < 0.5);
      const reach = Math.max(...shadow.map(({ x }) => x));
      assert.ok(Math.abs(reach - 2 - 0.15 * Math.SQRT2) < 0.1, String(reach));
      const widthOfEdge = (x: number): number => {
        const column = visible.filter((_, pixel) => Math.abs(floorAt(pixel).x - x) < 1 / 32);
        return column.reduce((sum, value) => sum + value * (1 - value), 0);
      };
      assert.ok(widthOfEdge(1.97) > widthOfEdge(0.41) * 1.5, "the far end is as sharp as the near");
    },
  );

  test(
    `a post under a light straight above darkens only its own foot, with ${backend}`,
    inBrowser,
    async (t) => {
      const page = await openFixture(t, backend);
      const floor = { capsules: [post], directionToLight: straightUp, penumbra: hazySunlight };
      const row = along(await visibilityOnFloor(page, floor), 1 / 32);
      const at = (x: number): number =>
        row.find((spot) => Math.abs(spot.x - x) <= 1 / 32)?.visible ?? Number.NaN;
      assert.equal(at(0), 0);
      assert.equal(at(0.25), 1);
      assert.equal(at(-0.25), 1);
    },
  );
}

test(
  "start and end of a capsule can change places without changing its shadow",
  inBrowser,
  async (t) => {
    const page = await openFixture(t, "webgl");
    const penumbra = { minWidth: 0.02, angularDiameterOfLight: 0.3 };
    const upright: Capsule = { ...post, start: { x: 0, y: 1, z: 0 }, end: { x: 0, y: 3, z: 0 } };
    const leaning: Capsule = { ...upright, end: { x: 0.01, y: 3, z: 0 }, endRadius: 0.4 };
    for (const capsule of [upright, leaning]) {
      const turned: Capsule = {
        start: capsule.end,
        startRadius: capsule.endRadius,
        end: capsule.start,
        endRadius: capsule.startRadius,
      };
      const [one, other] = [
        await visibilityOnFloor(page, {
          capsules: [capsule],
          directionToLight: straightUp,
          penumbra,
        }),
        await visibilityOnFloor(page, {
          capsules: [turned],
          directionToLight: straightUp,
          penumbra,
        }),
      ];
      assert.ok(one.some((value) => value > 0 && value < 1));
      one.forEach((value, pixel) => {
        const about = JSON.stringify({ capsule, place: floorAt(pixel) });
        assert.ok(Math.abs(value - (other[pixel] ?? Number.NaN)) < 0.01, about);
      });
    }
  },
);

test("without capsules everything is lit", inBrowser, async (t) => {
  const page = await openFixture(t, "webgl");
  const floor = { capsules: [], directionToLight: straightUp, penumbra: sharp };
  const visible = await visibilityOnFloor(page, floor);
  assert.ok(visible.every((value) => value === 1));
});

test("more capsules than there is room for are refused", inBrowser, async (t) => {
  const page = await openFixture(t, "webgl");
  const capsules = Array<Capsule>(5).fill(post);
  const floor = { capsules, directionToLight: straightUp, penumbra: sharp };
  await assert.rejects(visibilityOnFloor(page, floor), /RangeError: 5 capsules .* 4/);
});

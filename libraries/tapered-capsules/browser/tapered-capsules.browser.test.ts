import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import type { TaperedCapsule } from "@melodic-software/tapered-capsules";

const { inBrowser, openPage } = await onScreen(import.meta.dirname, { webGpu: true });
const width = 128;
const height = 64;
const pixelsPerMeter = 16;

async function openFixture(t: TestContext, backend: string): Promise<Page> {
  const page = await openPage(t, {
    width: 320,
    height: 240,
    page: `fixtures/capsules.html?backend=${backend}`,
  });
  await page.waitForFunction(() => Reflect.has(globalThis, "fixture"));
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "fixture").backend), backend);
  return page;
}

const draw = (page: Page, capsules: readonly TaperedCapsule[], cameraX = 0): Promise<number[]> =>
  page.evaluate(([all, x]) => Reflect.get(globalThis, "fixture").draw(all, x), [
    capsules,
    cameraX,
  ] as const);

const placeOf = (pixel: number): { x: number; y: number } => ({
  x: ((pixel % width) + 0.5 - width / 2) / pixelsPerMeter,
  y: (height / 2 - Math.floor(pixel / width) - 0.5) / pixelsPerMeter,
});
const pixelAt = (x: number, y: number): number =>
  Math.floor(height / 2 - y * pixelsPerMeter) * width + Math.floor(x * pixelsPerMeter + width / 2);
const colorAt = (pixels: readonly number[], x: number, y: number): number[] =>
  pixels.slice(pixelAt(x, y) * 4, pixelAt(x, y) * 4 + 3);
const isLit = (pixels: readonly number[], pixel: number): boolean =>
  pixels.slice(pixel * 4, pixel * 4 + 3).some((value) => value > 0);

function depthInsideSweptBalls(
  { start, startRadius, end, endRadius }: TaperedCapsule,
  { x, y }: { readonly x: number; readonly y: number },
): number {
  let deepest = Number.NEGATIVE_INFINITY;
  for (let step = 0; step <= 500; step += 1) {
    const share = step / 500;
    const centerX = start.x + (end.x - start.x) * share;
    const centerY = start.y + (end.y - start.y) * share;
    const radius = startRadius + (endRadius - startRadius) * share;
    deepest = Math.max(deepest, radius - Math.hypot(x - centerX, y - centerY));
  }
  return deepest;
}

function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48_271) % 2_147_483_647;
    return state / 2_147_483_647;
  };
}

function randomBone(random: () => number): TaperedCapsule {
  const joint = (): { x: number; y: number; z: number } => ({
    x: random() * 5 - 2.5,
    y: random() * 2 - 1,
    z: random() * 6 - 3,
  });
  return {
    start: joint(),
    startRadius: 0.1 + random() * 0.8,
    end: joint(),
    endRadius: 0.1 + random() * 0.8,
  };
}

const origin = { x: 0, y: 0, z: 0 };
const ballWithinBall: TaperedCapsule = {
  start: origin,
  startRadius: 1.5,
  end: { x: 0.3, y: 0.2, z: 0 },
  endRadius: 0.4,
};
const ball: TaperedCapsule = { start: origin, startRadius: 1, end: origin, endRadius: 1 };
const fromAbove: TaperedCapsule = {
  start: { x: 1, y: -2, z: 0 },
  startRadius: 0.3,
  end: { x: 1, y: 2, z: 0 },
  endRadius: 0.9,
};

for (const backend of ["webgpu", "webgl"]) {
  test(
    `the outline is that of a ball which shrinks on its way, with ${backend}`,
    inBrowser,
    async (t) => {
      const page = await openFixture(t, backend);
      const random = seededRandom(11);
      const bones = Array.from({ length: 20 }, () => randomBone(random));
      for (const capsule of [ball, ballWithinBall, fromAbove, ...bones]) {
        const pixels = await draw(page, [capsule]);
        for (let pixel = 0; pixel < width * height; pixel += 1) {
          const depth = depthInsideSweptBalls(capsule, placeOf(pixel));
          if (Math.abs(depth) > 1 / pixelsPerMeter) {
            const about = JSON.stringify({ capsule, place: placeOf(pixel), depth });
            assert.equal(isLit(pixels, pixel), depth > 0, about);
          }
        }
      }
    },
  );

  test(`the surface leans as far as the capsule tapers, with ${backend}`, inBrowser, async (t) => {
    const page = await openFixture(t, backend);
    const sineOfTaper = 0.4;
    const pixels: number[] = await page.evaluate(() =>
      Reflect.get(globalThis, "fixture").drawNormals({
        start: { x: -1, y: 0, z: 0 },
        startRadius: 1,
        end: { x: 1, y: 0, z: 0 },
        endRadius: 0.2,
      }),
    );
    const normalAt = (x: number, y: number): number[] =>
      colorAt(pixels, x, y).map((value) => (value / 255 - 0.5) * 2);
    const near = (actual: readonly number[], expected: readonly number[]): void =>
      assert.ok(
        actual.every((value, index) => Math.abs(value - (expected[index] ?? 0)) < 0.07),
        `${actual} instead of ${expected}`,
      );
    near(normalAt(0, 0), [sineOfTaper, 0, Math.sqrt(1 - sineOfTaper ** 2)]);
    near(normalAt(0.5, 0), [sineOfTaper, 0, Math.sqrt(1 - sineOfTaper ** 2)]);
    near(normalAt(-1, 0), [0, 0, 1]);
    near(normalAt(-1.6, 0), [-0.6, 0, 0.8]);
    near(normalAt(-1, 0.6), [0, 0.6, 0.8]);
  });

  test(`capsules keep their own colors in one draw call, with ${backend}`, inBrowser, async (t) => {
    const page = await openFixture(t, backend);
    const standing = (x: number, color: number): TaperedCapsule => ({
      start: { x, y: -1, z: 0 },
      startRadius: 0.4,
      end: { x, y: 1, z: 0 },
      endRadius: 0.2,
      color,
    });
    const pixels = await draw(page, [
      standing(-2, 0xff0000),
      standing(0, 0x00ff00),
      standing(2, 0x0000ff),
    ]);
    assert.deepEqual(
      [-2, 0, 2].map((x) => colorAt(pixels, x, 0)),
      [
        [255, 0, 0],
        [0, 255, 0],
        [0, 0, 255],
      ],
    );
    assert.equal(await page.evaluate(() => Reflect.get(globalThis, "fixture").drawCalls), 1);
    const fewer = await draw(page, [standing(2, 0xff0000)]);
    assert.deepEqual(
      [-2, 0, 2].map((x) => colorAt(fewer, x, 0)),
      [
        [0, 0, 0],
        [0, 0, 0],
        [255, 0, 0],
      ],
    );
  });

  test(
    `capsules that moved far away are still in view there, with ${backend}`,
    inBrowser,
    async (t) => {
      const page = await openFixture(t, backend);
      await draw(page, [ball]);
      const far = { x: 500, y: 0, z: 0 };
      const pixels = await draw(page, [{ ...ball, start: far, end: far }], far.x);
      assert.deepEqual(colorAt(pixels, 0, 0), [255, 255, 255]);
    },
  );
}

test("more capsules than there is room for are refused", inBrowser, async (t) => {
  const page = await openFixture(t, "webgl");
  await assert.rejects(draw(page, [ball, ball, ball, ball]), /RangeError: 4 capsules .* 3/);
});

test("a pointer never hits the unshaped template of the capsules", inBrowser, async (t) => {
  const page = await openFixture(t, "webgl");
  await draw(page, [ball]);
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "fixture").pickInMiddle()), 0);
});

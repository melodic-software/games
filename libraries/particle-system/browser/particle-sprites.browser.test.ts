import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import type { Particle } from "@melodic-software/particle-system";

const { inBrowser, openPage } = await onScreen(import.meta.dirname, { webGpu: true });
const width = 128;
const pixelsPerMeter = 16;

async function openFixture(t: TestContext, backend: string): Promise<Page> {
  const page = await openPage(t, {
    width: 320,
    height: 240,
    page: `fixtures/particles.html?backend=${backend}`,
  });
  await page.waitForFunction(() => Reflect.has(globalThis, "fixture"));
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "fixture").backend), backend);
  return page;
}

const draw = (page: Page, particles: readonly Particle[]): Promise<number[]> =>
  page.evaluate((all) => Reflect.get(globalThis, "fixture").drawParticles(all), particles);

interface Area {
  readonly centerX: number;
  readonly centerY: number;
  readonly width: number;
  readonly height: number;
  readonly pixels: number;
}

function areaOf(pixels: readonly number[], channel: number): Area {
  const lit = pixels.flatMap((value, index) =>
    index % 4 === channel && value > 20 ? [index] : [],
  );
  const columns = lit.map((index) => ((index - channel) / 4) % width);
  const rows = lit.map((index) => Math.floor(index / 4 / width));
  const [left, right] = [Math.min(...columns), Math.max(...columns) + 1];
  const [top, bottom] = [Math.min(...rows), Math.max(...rows) + 1];
  return {
    centerX: ((left + right) / 2 - width / 2) / pixelsPerMeter,
    centerY: (32 - (top + bottom) / 2) / pixelsPerMeter,
    width: (right - left) / pixelsPerMeter,
    height: (bottom - top) / pixelsPerMeter,
    pixels: lit.length,
  };
}

const redLeaf: Particle = {
  position: { x: -2, y: 0, z: 0 },
  velocity: { x: 0, y: 0, z: 0 },
  rotation: 0,
  size: 1,
  color: 0xff0000,
  opacity: 1,
};
const blueLeaf: Particle = { ...redLeaf, position: { x: 2, y: 1, z: 3 }, size: 0.5, color: 0xff };

for (const backend of ["webgpu", "webgl"]) {
  test(
    `each particle is drawn at its place, size and color with ${backend}`,
    inBrowser,
    async (t) => {
      const pixels = await draw(await openFixture(t, backend), [redLeaf, blueLeaf]);
      assert.deepEqual(areaOf(pixels, 0), {
        centerX: -2,
        centerY: 0,
        width: 1,
        height: 1,
        pixels: 256,
      });
      assert.deepEqual(areaOf(pixels, 2), {
        centerX: 2,
        centerY: 1,
        width: 0.5,
        height: 0.5,
        pixels: 64,
      });
    },
  );

  test(`rotation and opacity of a particle are seen with ${backend}`, inBrowser, async (t) => {
    const pixels = await draw(await openFixture(t, backend), [
      { ...redLeaf, rotation: Math.PI / 4 },
      { ...blueLeaf, opacity: 0.5 },
    ]);
    const turned = areaOf(pixels, 0);
    assert.ok(Math.abs(turned.width - Math.SQRT2) < 0.15, JSON.stringify(turned));
    const strongestBlue = Math.max(...pixels.filter((_, index) => index % 4 === 2));
    assert.ok(Math.abs(strongestBlue - 128) <= 2, String(strongestBlue));
  });

  test(`a particle that is gone is no longer drawn with ${backend}`, inBrowser, async (t) => {
    const page = await openFixture(t, backend);
    await draw(page, [redLeaf, blueLeaf]);
    const pixels = await draw(page, [{ ...blueLeaf, position: { x: -3, y: -1, z: 0 } }]);
    assert.equal(areaOf(pixels, 0).pixels, 0);
    assert.equal(areaOf(pixels, 2).centerX, -3);
    const empty = await draw(page, []);
    assert.ok(empty.every((value, index) => index % 4 === 3 || value === 0));
  });
}

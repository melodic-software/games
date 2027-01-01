import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";
import { createParticleSystem, type Vector3 } from "@melodic-software/particle-system";

import type { FountainFixture } from "./fixtures/fountain.ts";

const { inBrowser, openPage } = await onScreen(import.meta.dirname, { webGpu: true });
const width = 128;
const pixelsPerMeter = 16;
const brightnessOfDroplet = 10;

async function openFixture(t: TestContext, backend: string): Promise<Page> {
  const page = await openPage(t, {
    width: 320,
    height: 240,
    page: `fixtures/fountain.html?backend=${backend}`,
  });
  await page.waitForFunction(() => Reflect.has(globalThis, "fixture"));
  assert.equal(await page.evaluate(() => Reflect.get(globalThis, "fixture").backend), backend);
  return page;
}

type Call = {
  [Name in keyof FountainFixture]: FountainFixture[Name] extends (...words: infer Words) => unknown
    ? readonly [Name, ...Words]
    : never;
}[keyof FountainFixture];

async function pixelsAfter(page: Page, ...calls: readonly Call[]): Promise<number[]> {
  const pixels: number[] = await page.evaluate((all) => {
    const fixture = Reflect.get(globalThis, "fixture");
    for (const [name, ...words] of all) {
      fixture[name](...words);
    }
    return fixture.pixels();
  }, calls);
  return pixels.filter((_, index) => index % 4 === 0);
}

const dropletsIn = (pixels: readonly number[]): number =>
  pixels.reduce((sum, value) => sum + value, 0) / brightnessOfDroplet;

const mist = { maxParticles: 1000, emissionRate: 100, lifetime: 2 };

for (const backend of ["webgpu", "webgl"]) {
  test(
    `a fountain holds its rate times its lifetime, at every frame rate, with ${backend}`,
    inBrowser,
    async (t) => {
      const page = await openFixture(t, backend);
      for (const framesPerSecond of [30, 120]) {
        const pixels = await pixelsAfter(
          page,
          ["openMist", mist],
          ["run", framesPerSecond * 4, 1 / framesPerSecond],
        );
        const alive = dropletsIn(pixels);
        assert.ok(Math.abs(alive - 200) <= 4, `${alive} at ${framesPerSecond} frames a second`);
      }
    },
  );

  test(`droplets scatter over the whole area, with ${backend}`, inBrowser, async (t) => {
    const page = await openFixture(t, backend);
    const scatter = async (seed: number): Promise<number[]> =>
      pixelsAfter(page, ["openMist", { ...mist, emissionRate: 1000, seed }], ["run", 1, 1]);
    const pixels = await scatter(0);
    const quarters = [0, 0, 0, 0];
    pixels.forEach((value, pixel) => {
      const isRight = pixel % width >= width / 2;
      const isLower = pixel >= pixels.length / 2;
      const quarter = Number(isRight) + 2 * Number(isLower);
      quarters[quarter] = (quarters[quarter] ?? 0) + value / brightnessOfDroplet;
    });
    assert.equal(dropletsIn(pixels), 1000);
    assert.ok(
      quarters.every((count) => count > 190 && count < 310),
      quarters.join(),
    );
    const litPixels = pixels.filter((value) => value > 0).length;
    assert.ok(litPixels > 900, `${litPixels} places for 1000 droplets`);
    assert.deepEqual(await scatter(0), pixels);
    assert.notDeepEqual(await scatter(1), pixels);
  });

  test(
    `a full pool replaces its oldest droplets, and an empty one draws none, with ${backend}`,
    inBrowser,
    async (t) => {
      const page = await openFixture(t, backend);
      const small = { maxParticles: 64, emissionRate: 100, lifetime: 50 };
      assert.equal(dropletsIn(await pixelsAfter(page, ["openMist", small])), 0);
      assert.equal(dropletsIn(await pixelsAfter(page, ["run", 1, 0.5])), 50);
      assert.equal(dropletsIn(await pixelsAfter(page, ["run", 3, 1])), 64);
      assert.equal(dropletsIn(await pixelsAfter(page, ["clear"])), 0);
      assert.equal(dropletsIn(await pixelsAfter(page, ["run", 1, 0.1])), 10);
      const stopped = await pixelsAfter(page, ["setEmissionRate", 0], ["run", 10, 1]);
      assert.equal(dropletsIn(stopped), 10);
      assert.equal(dropletsIn(await pixelsAfter(page, ["run", 41, 1])), 0);
    },
  );

  test(
    `a droplet flies as the same particle does in the simulation on the CPU, with ${backend}`,
    inBrowser,
    async (t) => {
      const page = await openFixture(t, backend);
      const pixels = await pixelsAfter(
        page,
        ["openJet"],
        ["run", 1, 1],
        ["setEmissionRate", 0],
        ["run", 24, 1 / 24],
      );
      const lit = pixels.flatMap((value, pixel) => (value > 128 ? [pixel] : []));
      assert.equal(lit.length, 9);
      const mean = (values: readonly number[]): number =>
        values.reduce((sum, value) => sum + value, 0) / values.length;
      const x = (mean(lit.map((pixel) => pixel % width)) + 0.5 - 64) / pixelsPerMeter;
      const y = (32 - 0.5 - mean(lit.map((pixel) => Math.floor(pixel / width)))) / pixelsPerMeter;
      const cpuSystem = createParticleSystem(
        {
          maxParticles: 1,
          gravity: 9.8,
          drag: 0.8,
          lifetime: [9, 9],
          fadeOut: 1,
          maxAngularSpeed: 0,
        },
        () => 0.5,
      );
      cpuSystem.burst({
        position: { x: -3, y: -1, z: 0 },
        count: 1,
        velocity: { x: 4, y: 6, z: 0 },
        velocitySpread: 0,
        size: [1, 1],
        colors: [0xffffff],
      });
      cpuSystem.step(1);
      const expected: Vector3 = cpuSystem.particles[0]?.position ?? assert.fail();
      assert.ok(Math.abs(x - expected.x) <= 1 / pixelsPerMeter, `${x} instead of ${expected.x}`);
      assert.ok(Math.abs(y - expected.y) <= 1 / pixelsPerMeter, `${y} instead of ${expected.y}`);
    },
  );
}

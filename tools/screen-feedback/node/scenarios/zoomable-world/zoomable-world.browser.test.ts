import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { seePicture } from "../../fixtures/picture.ts";
import type { Point } from "../../fixtures/places.ts";
import { commentAt, inBrowser, isMarkAt, openPageIn, valueAtLast } from "../scenarios.ts";

interface Camera extends Point {
  readonly width: number;
}
interface World {
  readonly camera: Camera;
  readonly heard: string[];
  readonly places: readonly Point[];
  fly(next: Partial<Camera>): void;
  toScreen(at: Point): Point;
}
const fly = (page: Page, next: Partial<Camera>): Promise<void> =>
  page.evaluate((view) => (Reflect.get(globalThis, "world") as World).fly(view), next);
const placeNow = (page: Page): Promise<Point> =>
  page.evaluate(() => {
    const { places, toScreen } = Reflect.get(globalThis, "world") as World;
    return toScreen(places[7] ?? { x: 0, y: 0 });
  });
const heardNow = (page: Page): Promise<string[]> =>
  page.evaluate(() => (Reflect.get(globalThis, "world") as World).heard.splice(0));

test(
  "a mark on a place of a zoomable world is there after flying away and back",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask, browser } = await openPageIn(cleanUp, import.meta.dirname);
    const { x = 0, y = 0 } = await page.evaluate(
      () => (Reflect.get(globalThis, "world") as World).places[7] ?? { x: 0, y: 0 },
    );
    await fly(page, { x, y, width: 100 });
    await page.mouse.move(300, 300);
    await page.mouse.wheel(0, 100);
    await page.keyboard.press("ArrowLeft");
    await valueAtLast(async () => new Set(await heardNow(page)), new Set(["keydown", "wheel"]));
    await commentAt({ page, person }, await placeNow(page), "The river is missing");
    assert.ok(
      !(await heardNow(page)).includes("keydown"),
      "the world hears no letter of a comment",
    );

    for (const view of [{ width: 2000 }, { x: 30, y: 30, width: 5 }, { x, y, width: 100 }]) {
      await fly(page, view);
      const wanted = await placeNow(page);
      const isInSight = wanted.x > 0 && wanted.x < 1280 && wanted.y > 0 && wanted.y < 800;
      if (isInSight) {
        await valueAtLast(() => isMarkAt(person, wanted), true);
      }
    }
    await fly(page, { x: 30, y: 30, width: 5 });
    await person.press("Show the place of comment 1");
    await valueAtLast(async () => isMarkAt(person, await placeNow(page)), true);

    const { comment } = await ask({ word: "comments", comment: "c1" });
    assert.match(comment.about, /Place 7/);
    assert.match(JSON.stringify(comment.target), /place-7/);
    assert.equal(JSON.parse(comment.details.pageState.now).width, 100);
    const { count } = await seePicture(browser, comment.screenshots[0].unmarked);
    assert.ok(count("#0000ff") > 100_000, "the world is in the picture");
  },
);

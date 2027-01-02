import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { commentAt, inBrowser, openPageIn, valueAtLast } from "../scenarios.ts";

interface Room {
  readonly seed: number;
  readonly things: readonly { readonly name: string; readonly box: DOMRectInit }[];
}
const roomNow = (page: Page): Promise<Room> =>
  page.evaluate(() => (Reflect.get(globalThis, "room") as () => Room)());

test(
  "a note on an object tells its name and seed, and opens the same room",
  inBrowser,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await openPageIn(cleanUp, import.meta.dirname);
    const before = await roomNow(page);
    const { x = 0, y = 0 } = before.things.find(({ name }) => name === "Barrel")?.box ?? {};
    await commentAt({ page, person }, { x: x + 40, y: y + 40 }, "Hide a letter in here");
    const { comment } = await ask({ word: "comments", comment: "c1" });
    assert.match(comment.about, /Barrel/);
    assert.equal(comment.details.pageState.description, "Room of seed 41");

    await page.goto(`${page.url()}?seed=7`);
    assert.notDeepEqual(await roomNow(page), before);
    await page.evaluate((now) => {
      const { state } = Reflect.get(globalThis, "screenFeedback");
      state.restore(JSON.parse(now));
    }, comment.details.pageState.now);
    await valueAtLast(() => roomNow(page), before);
  },
);

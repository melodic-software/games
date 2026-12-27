import assert from "node:assert/strict";
import { test } from "node:test";

import type { Page } from "playwright-core";

import { failWhenFrozen, summarizeFrames } from "./frame-times.ts";

test("a few slow frames show up without moving the middle", () => {
  const frames = [...Array<number>(97).fill(4), 30, 30, 90];
  assert.deepEqual(summarizeFrames(frames), { middle: 4, slowestOnePercent: 30, slowest: 90 });
});

test("99 of 100 frames are at least as fast as the slowest one percent, for any number of frames", () => {
  for (const count of [1, 2, 99, 100, 101, 120, 199, 1_000]) {
    const frames = Array.from({ length: count }, (_, index) => index + 1);
    const { slowestOnePercent = 0 } = summarizeFrames(frames) ?? {};
    const asFast = frames.filter((time) => time <= slowestOnePercent).length;
    assert.ok(asFast / count >= 0.99, `${asFast} of ${count}`);
  }
});

test("no frames give no numbers", () => {
  assert.equal(summarizeFrames([]), null);
});

test("a page that freezes while it is asked is told, though Playwright waits forever", async () => {
  const page = {
    waitForTimeout: async () => {},
    waitForFunction: () => new Promise(() => {}),
  } as unknown as Page;
  await assert.rejects(failWhenFrozen(page, 20), /^Error: The page stopped answering/);
});

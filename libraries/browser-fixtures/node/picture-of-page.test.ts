import assert from "node:assert/strict";
import { test } from "node:test";

import { pictureOf } from "./picture-of-page.ts";

const empty = "Protocol error (Page.captureScreenshot): Unable to capture screenshot";
const image = Buffer.from("image");
function pageThatSays(...faults: readonly string[]) {
  const left = [...faults];
  return {
    frames: 0,
    evaluate(): Promise<never> {
      this.frames += 1;
      return Promise.resolve(undefined as never);
    },
    screenshot(): Promise<Buffer<ArrayBuffer>> {
      const fault = left.shift();
      return fault ? Promise.reject(new Error(fault)) : Promise.resolve(image);
    },
  };
}

test("a page that had drawn nothing yet is asked again after new frames", async () => {
  const page = pageThatSays(empty, empty);
  assert.equal(await pictureOf(page), image);
  assert.equal(page.frames, 3);
});
test("a page that never draws fails", async () => {
  await assert.rejects(pictureOf(pageThatSays(empty, empty, empty)), /Unable to capture/);
});
test("any other fault counts at once", async () => {
  await assert.rejects(pictureOf(pageThatSays("Target closed")), /Target closed/);
});

import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { PNG } from "pngjs";

import { onScreen } from "./fixture-browser.ts";
import { type Box, measureInk, signsIn } from "./ink.ts";

const { inBrowser, openPage } = await onScreen(join(import.meta.dirname, "fixtures/lamp"));

const size = { width: 40, height: 30 };
const key = { left: 5, top: 4, right: 35, bottom: 24 };
const letter = { left: 17, top: 8, right: 23, bottom: 17 };
const gray = (value: number): number[] => [value, value, value, 255];

function drawn(layers: readonly (readonly [Box, number])[]): Uint8Array {
  const picture = new PNG(size);
  for (let at = 0; at < size.width * size.height; at += 1) {
    const [x, y] = [at % size.width, Math.floor(at / size.width)];
    const [, value = 90] =
      layers.findLast(
        ([{ left, top, right, bottom }]) => x >= left && x < right && y >= top && y < bottom,
      ) ?? [];
    picture.data.set(gray(value), at * 4);
  }
  return PNG.sync.write(picture);
}
function offOn(layers: readonly (readonly [Box, number])[], sign = letter, seen = key) {
  const box = { ...sign, top: key.top, bottom: key.bottom };
  const [found] = measureInk(drawn(layers), 1, [
    {
      name: "A",
      kind: "letter",
      control: 0,
      face: seen,
      box,
      words: box,
      isAlone: true,
      hasOtherRows: false,
    },
  ]);
  return [found?.down, found?.across];
}

const face: readonly [Box, number] = [key, 230];
const lip: readonly [Box, number] = [{ ...key, top: 21 }, 130];
const aboveLip = { ...key, bottom: 21 };

test("a letter in the middle of its key is not off", () => {
  const middle = { ...letter, top: 9, bottom: 19 };
  assert.deepEqual(offOn([face, [middle, 20]], middle), [0, 0]);
});
test("the lip of a key is no part of its letter", () => {
  assert.deepEqual(offOn([face, lip, [letter, 20]], letter, aboveLip), [0, 0]);
  assert.deepEqual(offOn([face, lip, [letter, 20]]), [-1.5, 0]);
});
test("a letter beside the middle is off to its side", () => {
  const aside = { ...letter, left: 19, right: 25 };
  assert.deepEqual(offOn([face, lip, [aside, 20]], aside, aboveLip), [0, 2]);
});
test("a row that the letter covers by half counts by half", () => {
  const half = { ...letter, top: 17, bottom: 18 };
  assert.deepEqual(offOn([face, lip, [letter, 20], [half, 125]], letter, aboveLip), [0.25, 0]);
});
test("what stands below a letter is not its ink", () => {
  const dot = { ...letter, top: 19, bottom: 20 };
  assert.deepEqual(offOn([face, lip, [letter, 20], [dot, 20]], letter, aboveLip), [0, 0]);
});
test("A yellow badge had no face, so nobody measured its letter.", inBrowser, async (t) => {
  const page = await openPage(t, { width: 640, height: 480, page: "index.html" });
  await page.evaluate(() => {
    const badge = document.createElement("span");
    badge.textContent = "A";
    badge.style.background = "rgb(255, 255, 0)";
    document.body.replaceChildren(badge);
  });
  const signs = await page.evaluate<unknown[]>(`(${signsIn})()`);
  assert.equal(signs.length, 1);
});

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { paintPicture } from "./fixtures/paint-picture.ts";
import { imageMagick, openPictureCopies, widthsUpTo } from "./picture-copies.ts";

const folder = mkdtempSync(join(tmpdir(), "look-copies-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const copies = openPictureCopies(join(folder, "copies"));
const withImageMagick = {
  skip: (await copies.canMake()) ? false : "ImageMagick is not on this computer",
};
const measure = (file: string | undefined, what: string): number[] =>
  spawnSync(imageMagick, [file ?? "", "-format", what, "info:"], { encoding: "utf8" })
    .stdout.split(" ")
    .map(Number);

test(
  "Small pictures had jagged edges, because a browser shrank a piece of a large one.",
  withImageMagick,
  async () => {
    const file = join(folder, "edges.png");
    const size = { width: 1600, height: 800 };
    writeFileSync(
      file,
      paintPicture(size, (across) => {
        if (across < 800) {
          return [200, 0, 0];
        }
        return across % 2 === 0 ? [0, 0, 0] : [255, 255, 255];
      }),
    );
    assert.deepEqual(await copies.sizeOf(file), size);
    const piece = { left: 0.5, top: 0, width: 0.5, height: 1 };
    const copy = await copies.copyOf({ file, size, piece }, 200);
    const [width, unevenness = 1] = measure(copy, "%w %[fx:standard_deviation]");
    assert.equal(width, 240);
    assert.ok(unevenness < 0.02, `It should be even, but differs by ${unevenness}.`);
  },
);

test(
  "An option showed the picture of another one, when many copies were made at once.",
  withImageMagick,
  async () => {
    const size = { width: 400, height: 200 };
    const piece = { left: 0, top: 0, width: 1, height: 1 };
    const grays = Array.from({ length: 16 }, (_, index) => index * 16);
    const made = await Promise.all(
      grays.map((gray) => {
        const file = join(folder, `gray-${gray}.png`);
        writeFileSync(
          file,
          paintPicture(size, () => [gray, gray, gray]),
        );
        return copies.copyOf({ file, size, piece }, 160);
      }),
    );
    assert.equal(new Set(made).size, grays.length);
    const seen = made.map((copy) => measure(copy, "%[fx:round(mean*255)]")[0] ?? 0);
    const isNear = seen.every((gray, index) => Math.abs(gray - (grays[index] ?? 0)) <= 3);
    assert.ok(isNear, `Asked for ${grays}, and got ${seen}.`);
  },
);

test("Copies never enlarge a picture, and end with its own size", () => {
  assert.deepEqual(widthsUpTo(700), [160, 240, 320, 480, 640, 700]);
  assert.deepEqual(widthsUpTo(100), [100]);
});

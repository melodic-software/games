import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";

import { imageMagick, openPictureCopies, type Size } from "./image-resizer.ts";

const folder = mkdtempSync(join(tmpdir(), "picture-copies-"));
after(() => rmSync(folder, { recursive: true, force: true }));
const copies = openPictureCopies(join(folder, "copies"));
const withImageMagick = {
  skip: (await copies.canMake()) ? false : "ImageMagick is not on this computer",
};
const measure = (file: string | undefined, what: string): number[] =>
  spawnSync(imageMagick, [file ?? "", "-format", what, "info:"], { encoding: "utf8" })
    .stdout.split(" ")
    .map(Number);

function paint(file: string, { width, height }: Size, ...how: readonly string[]): void {
  const words = ["-size", `${width}x${height}`, "xc:black", ...how, file];
  assert.equal(spawnSync(imageMagick, words).status, 0);
}
const small = { width: 400, height: 200 };
const paintGray = (file: string, gray: number): void =>
  paint(file, small, "-fill", `rgb(${gray},${gray},${gray})`, "-colorize", "100");
const meanOf = (copy: string | undefined): number => measure(copy, "%[fx:round(mean*255)]")[0] ?? 0;

test(
  "Small pictures had jagged edges, because a browser shrank a piece of a large one.",
  withImageMagick,
  async () => {
    const file = join(folder, "edges.png");
    const size = { width: 1600, height: 800 };
    paint(file, size, "-fx", "i < 800 ? 1 : i % 2");
    assert.deepEqual(await copies.sizeOf(file), size);
    const piece = { left: 0.5, top: 0, width: 0.5, height: 1 };
    const copy = await copies.copyOf({ file, size, piece }, 200);
    const what = "%w %[fx:standard_deviation] %[fx:mean]";
    const [width, unevenness = 1, mean = 0] = measure(copy, what);
    assert.equal(width, 240);
    assert.ok(unevenness < 0.02, `It should be even, but differs by ${unevenness}.`);
    assert.ok(Math.abs(mean - 0.5) < 0.05, `It should be the striped half, but is ${mean}.`);
  },
);

test(
  "An option showed the picture of another one, when many copies were made at once.",
  withImageMagick,
  async () => {
    const grays = Array.from({ length: 16 }, (_, index) => index * 16);
    const made = await Promise.all(
      grays.map((gray) => {
        const file = join(folder, `gray-${gray}.png`);
        paintGray(file, gray);
        return copies.copyOf({ file, size: small }, 160);
      }),
    );
    assert.equal(new Set(made).size, grays.length);
    const seen = made.map(meanOf);
    const isNear = seen.every((gray, index) => Math.abs(gray - (grays[index] ?? 0)) <= 3);
    assert.ok(isNear, `Asked for ${grays}, and got ${seen}.`);
  },
);

test("A picture that was changed kept showing its old copy.", withImageMagick, async () => {
  const file = join(folder, "changing.png");
  const seen: number[] = [];
  for (const gray of [40, 200]) {
    paintGray(file, gray);
    seen.push(meanOf(await copies.copyOf({ file, size: small }, 160)));
  }
  const [before = 0, after = 0] = seen;
  assert.ok(after - before > 100, `It was ${before}, and is ${after}.`);
  assert.equal(await copies.copyOf({ file: `${file}.gone`, size: small }, 160), undefined);
});

test("Copies never enlarge a picture, and end with its own size", () => {
  assert.deepEqual(copies.widthsUpTo(700), [160, 240, 320, 480, 640, 700]);
  assert.deepEqual(copies.widthsUpTo(100), [100]);
});

test(
  "A page that named its own widths and quality got the usual ones.",
  withImageMagick,
  async () => {
    const file = join(folder, "noise.png");
    const size = { width: 900, height: 450 };
    paint(file, size, "+noise", "Random");
    const bytesOf = async (quality: number): Promise<number> => {
      const own = openPictureCopies(join(folder, `quality-${quality}`), { widths: [300], quality });
      assert.deepEqual(own.widthsUpTo(size.width), [300, 900]);
      const copy = (await own.copyOf({ file, size }, 200)) ?? "";
      assert.deepEqual(measure(copy, "%w"), [300]);
      return statSync(copy).size;
    };
    assert.ok((await bytesOf(20)) < (await bytesOf(90)) / 2);
  },
);

test(
  "A picture that could not be read for a while never got a copy.",
  withImageMagick,
  async (t) => {
    const file = join(folder, "closed.png");
    paintGray(file, 100);
    chmodSync(file, 0);
    t.after(() => chmodSync(file, 0o600));
    const ask = (): Promise<string | undefined> => copies.copyOf({ file, size: small }, 160);
    const isReadable = await ask().then(Boolean, () => false);
    if (isReadable) {
      t.skip("Whoever runs this may open every file");
      return;
    }
    chmodSync(file, 0o600);
    assert.equal(measure(await ask(), "%w")[0], 160);
  },
);

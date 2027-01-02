import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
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

test("A copy kept words that were hidden in its picture.", withImageMagick, async () => {
  const file = join(folder, "words.jpg");
  const size = { width: 60, height: 30 };
  paint(file, size);
  const picture = readFileSync(file);
  const exif = Buffer.from("49492a0008000000010012010300010000000600000000000000", "hex");
  const sections = [
    Buffer.concat([Buffer.from("Exif\0\0"), exif]),
    Buffer.from(
      "http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x='adobe:ns:meta/'>Maker</x:xmpmeta>",
    ),
  ].map((content) => {
    const head = Buffer.from([0xff, 0xe1, 0, 0]);
    head.writeUInt16BE(content.length + 2, 2);
    return Buffer.concat([head, content]);
  });
  writeFileSync(file, Buffer.concat([picture.subarray(0, 2), ...sections, picture.subarray(2)]));
  assert.ok(readFileSync(file).includes("Maker"));
  const copy = (await copies.copyOf({ file, size }, 0)) ?? "";
  const content = readFileSync(copy);
  assert.ok(!["Maker", "EXIF", "XMP"].some((words) => content.includes(words)));
});

test(
  "A copy that failed was never made again, or the next one took the place of another.",
  withImageMagick,
  async () => {
    const own = openPictureCopies(join(folder, "after-failure"));
    const [broken, dark, light] = ["broken", "dark", "light"].map((name) =>
      join(folder, `${name}.png`),
    ) as [string, string, string];
    writeFileSync(broken, "no picture");
    paintGray(dark, 40);
    paintGray(light, 200);
    const ask = (file: string) => own.copyOf({ file, size: small }, 160);
    const [none, first] = await Promise.all([ask(broken), ask(dark)]);
    assert.equal(none, undefined);
    const second = await ask(light);
    assert.ok(meanOf(second) - meanOf(first) > 100, "both are kept");
    assert.notEqual(await ask(dark), second);

    const { PATH } = process.env;
    const late = { file: dark, size: small };
    process.env["PATH"] = folder;
    const without = await own.copyOf(late, 320).finally(() => {
      process.env["PATH"] = PATH;
    });
    assert.equal(without, undefined, "nothing can make a copy");
    assert.equal(measure(await own.copyOf(late, 320), "%w")[0], 320, "it is tried again");
  },
);

test(
  "A picture that is taller than WebP can be got no copy, or one with hidden words.",
  withImageMagick,
  async () => {
    const file = join(folder, "tall.png");
    const size = { width: 60, height: 17_000 };
    const label = ["-fill", "white", "-draw", "rectangle 0,0 60,200"];
    paint(file, size, ...label, "-set", "comment", "Maker", "-set", "Title", "Maker");
    assert.ok(readFileSync(file).includes("Maker"));
    const piece = { left: 0, top: 0.02, width: 1, height: 0.98 };
    const own = openPictureCopies(join(folder, "tall"), { widths: [30] });
    const copy = (await own.copyOf({ file, size, piece }, 60)) ?? "";
    assert.deepEqual(measure(copy, "%w %h %[fx:maxima]"), [60, 16_660, 0], "without the label");
    const content = readFileSync(copy);
    const kept = ["Maker", "tEXt", "zTXt", "iTXt", "eXIf", "tIME"];
    assert.deepEqual(
      kept.filter((words) => content.includes(words)),
      [],
    );
    const narrow = (await own.copyOf({ file, size, piece }, 30)) ?? "";
    assert.match(narrow, /\.webp$/, "a copy that fits stays as small as before");
  },
);

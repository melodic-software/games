import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";

import { openFormats, openToolbox } from "@melodic-software/command-runtime";
import { PNG } from "pngjs";

import { newRepository } from "../node/fixtures/try-page.ts";
import type { ComparedImages } from "../node/generated/compared-images.ts";
import { run } from "./compare-pictures.ts";

const example: ComparedImages = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../schemas/examples/compared-images.example.json"),
    "utf8",
  ),
);
const scratch = mkdtempSync(join(tmpdir(), "compare-test-"));
after(() => rmSync(scratch, { recursive: true, force: true }));

const [width, height] = [40, 30];
type Change = (picture: PNG) => void;
const differentFromNextDot = (index: number): number => (index * 7) % 251;

function draw(change: Change = () => {}, size = { width, height }): PNG {
  const picture = new PNG(size);
  picture.data.forEach((_, index) => {
    picture.data[index] = index % 4 === 3 ? 255 : differentFromNextDot(index);
  });
  change(picture);
  return picture;
}

function folderWith(pictures: Record<string, Buffer>): string {
  const folder = mkdtempSync(join(scratch, "pictures-"));
  for (const [name, bytes] of Object.entries(pictures)) {
    writeFileSync(join(folder, name), bytes);
  }
  return folder;
}

const onePicture = (picture: PNG, how = {}): string =>
  folderWith({ "a.png": PNG.sync.write(picture, how) });
const change =
  (left: number, top: number, { channel = 0, by = 1 } = {}): Change =>
  ({ data }) => {
    const at = (top * width + left) * 4 + channel;
    data[at] = (data[at] ?? 0) ^ by;
  };
const moveOneDot =
  (source: { left: number; top: number }, size: number): Change =>
  (picture) => {
    const { left, top } = source;
    draw().bitblt(picture, left, top, size, size, left + 1, top);
  };

test("ten small changes and ten other ways to save the same dots are all told apart", () => {
  const changes: Change[] = [
    change(0, 0),
    change(39, 0, { channel: 1 }),
    change(0, 29, { channel: 2 }),
    change(39, 29),
    change(20, 15, { channel: 3 }),
    change(7, 3, { by: 128 }),
    moveOneDot({ left: 0, top: 0 }, 1),
    moveOneDot({ left: 5, top: 5 }, 8),
    moveOneDot({ left: 30, top: 20 }, 9),
    (picture) => picture.data.fill(0, 0, 4),
  ];
  const savings = [
    ...[0, 1, 2, 3, 4].map((filterType) => ({ filterType })),
    ...[1, 3, 6].map((deflateLevel) => ({ deflateLevel })),
    { deflateStrategy: 0 },
    { deflateChunkSize: 1024 },
  ];
  const before = [onePicture(draw())];
  assert.deepEqual(
    changes.map((made) => run({ before, after: onePicture(draw(made)) }).same),
    changes.map(() => false),
  );
  assert.deepEqual(
    savings.map((how) => run({ before, after: onePicture(draw(), how) }).same),
    savings.map(() => true),
  );
});

const stripesInOneBit = [
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAABAQAAAADLe9LuAAAACklEQVR4nGNYBQAArACrZgvkawAAAABJRU5ErkJggg==",
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAABAQMAAADZzn0AAAAABlBMVEUAAAD///+l2Z/dAAAACklEQVR4nGNYBQAArACrZgvkawAAAABJRU5ErkJggg==",
].map((text) => Buffer.from(text, "base64"));
const stripesWithSuggestedPalette = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAABEAIAAAA88qRXAAAABlBMVEUAAAD///+l2Z/dAAAAEElEQVR42mP4DwYMYEAMGwCRuxfp+oRoBAAAAABJRU5ErkJggg==",
  "base64",
);

function stripes(bitDepth: 8 | 16, black = 0): Buffer {
  const line = new PNG({ width: 8, height: 1 });
  const most = 2 ** bitDepth - 1;
  const values = Array.from({ length: 32 }, (_, at) => (at % 4 === 3 || at % 8 < 4 ? most : black));
  line.data = Buffer.from((bitDepth === 8 ? Uint8Array : Uint16Array).from(values).buffer);
  return PNG.sync.write(line, { bitDepth });
}

test("the same dots with more or fewer bits for each are the same, and no other dots are", () => {
  const compare = (before: Buffer, after: Buffer): boolean =>
    run({ before: [folderWith({ "a.png": before })], after: folderWith({ "a.png": after }) }).same;
  const ways = [stripes(8), stripes(16), ...stripesInOneBit, stripesWithSuggestedPalette];
  for (const before of ways) {
    assert.deepEqual(
      ways.map((after) => compare(before, after)),
      ways.map(() => true),
    );
    assert.equal(compare(before, stripes(16, 1)), false);
    assert.equal(compare(before, stripes(8, 1)), false);
  }
});

test("a change is told with its place and its number of dots", () => {
  const twoDots: Change = (picture) => {
    change(3, 4)(picture);
    change(10, 6, { channel: 2 })(picture);
  };
  const { pictures } = run({ before: [onePicture(draw())], after: onePicture(draw(twoDots)) });
  assert.deepEqual(pictures, [
    { name: "a.png", result: "changed", dots: 2, place: { left: 3, top: 4, width: 8, height: 3 } },
  ]);
});

test("a picture that is missing, added or of another size is never the same", () => {
  const drawn = PNG.sync.write(draw());
  const wide = PNG.sync.write(draw(undefined, { width: height, height: width }));
  const answer = run({
    before: [folderWith({ "gone.png": drawn, "kept.png": drawn, "size.png": drawn })],
    after: folderWith({ "kept.png": drawn, "new.png": drawn, "size.png": wide }),
  });
  assert.equal(answer.same, false);
  assert.deepEqual(
    answer.pictures.map(({ name, result }) => [name, result]),
    [
      ["gone.png", "gone"],
      ["kept.png", "same"],
      ["size.png", "resized"],
      ["new.png", "new"],
    ],
  );
  const onlyGone = run({
    before: [folderWith({ "gone.png": drawn, "kept.png": drawn })],
    after: folderWith({ "kept.png": drawn }),
  });
  assert.equal(onlyGone.same, false);
});

test("a page that varies by itself may give any picture it gave before, and no other", () => {
  const takeUsual = () => onePicture(draw());
  const takeRare = () => onePicture(draw(change(1, 1)));
  const before = [takeUsual(), takeUsual(), takeRare()];
  assert.equal(run({ before, after: takeRare() }).same, true);
  const { same, pictures } = run({ before, after: onePicture(draw(change(1, 2))) });
  assert.equal(same, false);
  assert.equal(pictures[0]?.dots, 1);
});

test("a page that never gives the same picture twice is refused, even when one of them returns", () => {
  const take = (left: number) => onePicture(draw(change(left, 0)));
  const { same, pictures } = run({ before: [1, 2, 3].map(take), after: take(2) });
  assert.equal(same, false);
  assert.equal(pictures[0]?.result, "moving");
});

test("a picture that was cut off by a full disk proves nothing, even when nothing differs", () => {
  const drawn = PNG.sync.write(draw());
  const endInside = Buffer.concat([
    drawn.subarray(0, 100),
    drawn.subarray(-12),
    drawn.subarray(100, -4),
  ]);
  for (const bytes of [Buffer.alloc(0), drawn.subarray(0, 100), drawn.subarray(0, -4), endInside]) {
    const [first, second] = [folderWith({ "a.png": bytes }), folderWith({ "a.png": bytes })];
    assert.throws(() => run({ before: [first], after: second }), {
      message: /a\.png is not a whole PNG picture/,
      exitCode: 2,
    });
  }
});

test("a folder is never compared with itself", () => {
  const drawn = onePicture(draw());
  assert.throws(() => run({ before: [onePicture(draw()), drawn], after: `${drawn}/.` }), {
    message: /before and after the change/,
    exitCode: 2,
  });
});

test("a shell gets an answer in the format, and a no as the exit code", async () => {
  const { carryOut } = await openToolbox(newRepository());
  const drawn = onePicture(draw());
  const before = Object.freeze([drawn]);
  const [first, second] = example.pictures;
  assert.deepEqual([first?.result, second?.result], ["same", "changed"]);
  for (const [other, isNo] of [
    [onePicture(draw()), false],
    [onePicture(draw(change(0, 0))), true],
  ] as const) {
    const answer = await carryOut("compare-pictures", { before, after: other });
    assert.equal(answer.isNo, isNo);
  }
  const empty = mkdtempSync(join(scratch, "empty-"));
  assert.throws(() => run({ before: [drawn], after: empty }), {
    message: /no PNG pictures in/,
    exitCode: 2,
  });
});

test("compared-pictures/1 loads as compared-images/1", async () => {
  const repository = dirname(dirname(dirname(import.meta.dirname)));
  const formats = await openFormats(repository, { checksEach: false });
  const saved = (name: string, document: object): string => {
    const file = join(scratch, name);
    writeFileSync(file, JSON.stringify(document));
    return file;
  };
  const older = saved("older.json", { ...example, format: "compared-pictures" });
  const opened = formats.open(older, "compared-images/1");
  assert.equal(opened.format, "compared-images");
  const newer = saved("newer.json", example);
  assert.deepEqual(opened, formats.open(newer, "compared-images/1"));
  const pointer = "#/pictures/0/name";
  assert.equal(formats.pathAt(`${older}${pointer}`), formats.pathAt(`${newer}${pointer}`));
});

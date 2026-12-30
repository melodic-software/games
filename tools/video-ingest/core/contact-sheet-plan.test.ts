import assert from "node:assert/strict";
import test from "node:test";

import { buildMontageArgs, parseTileGrid, planContactSheets } from "./contact-sheet-plan.ts";

test("parseTileGrid parses valid WxH grids and rejects invalid ones", () => {
  assert.deepEqual(parseTileGrid("4x4"), { columns: 4, rows: 4, cellsPerSheet: 16 });
  assert.deepEqual(parseTileGrid("3x2"), { columns: 3, rows: 2, cellsPerSheet: 6 });
  assert.throws(() => parseTileGrid("0x4"));
  assert.throws(() => parseTileGrid("4x0"));
  assert.throws(() => parseTileGrid("wide"));
});

test("planContactSheets handles empty, single-page, and multi-page layouts", () => {
  const empty = planContactSheets([], "/out/sheet.jpg");
  assert.equal(empty.totalFrames, 0);
  assert.deepEqual(empty.pages, []);

  const single = planContactSheets(["a.png", "b.png", "c.png"], "/out/sheet.jpg", { tile: "2x2" });
  assert.equal(single.pages.length, 1);
  assert.equal(single.pages[0]?.outputPath, "/out/sheet.jpg");
  assert.equal(single.geometry, "640x360+4+4");

  const frames = Array.from({ length: 5 }, (_, i) => `/tmp/f-${i}.png`);
  const multi = planContactSheets(frames, "/out/sheet.jpg", {
    tile: "2x2",
    canvasWidth: 800,
    canvasHeight: 600,
    cellPadding: 2,
  });
  assert.equal(multi.pages.length, 2);
  assert.equal(multi.pages[0]?.outputPath, "/out/sheet-0.jpg");
  assert.equal(multi.pages[0]?.frameCount, 4);
  assert.equal(multi.pages[1]?.outputPath, "/out/sheet-1.jpg");
  assert.equal(multi.pages[1]?.frameCount, 1);
  assert.equal(multi.geometry, "400x300+2+2");

  const page = multi.pages[0];
  assert.ok(page);
  const args = buildMontageArgs(page, multi);
  assert.equal(args[0], "montage");
  assert.equal(args.at(-1), "/out/sheet-0.jpg");
  assert.ok(args.includes("400x300+2+2"));
});

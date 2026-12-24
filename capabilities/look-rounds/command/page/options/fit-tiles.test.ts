import assert from "node:assert/strict";
import { test } from "node:test";

import { rowTilesIn, tilesIn } from "./fit-tiles.ts";

test("Pictures side by side are as large as their place allows, and all of them are in sight", () => {
  const size = { gap: 10, name: 30 };
  assert.equal(tilesIn({ width: 1200, height: 700 }, 4, size).columns, 2);
  assert.equal(tilesIn({ width: 1200, height: 300 }, 4, size).columns, 4);
  for (const count of [2, 3, 5, 6, 8]) {
    const { columns, wide } = tilesIn({ width: 1200, height: 700 }, count, size);
    const rows = Math.ceil(count / columns);
    assert.ok(columns * wide + (columns - 1) * 10 <= 1200);
    assert.ok(rows * ((wide * 9) / 16 + 30) + (rows - 1) * 10 <= 701);
  }
});

test("Four rows are in sight at once, and of thirty rows the first four", () => {
  const wideOf = (rows: number): number =>
    rowTilesIn(
      { width: 900, height: 700 },
      { rows, most: 3 },
      { gap: 10, name: 30, title: 30, between: 20 },
    );
  assert.ok(4 * ((wideOf(4) * 9) / 16 + 60) + 3 * 20 <= 701);
  assert.equal(wideOf(30), wideOf(4));
});

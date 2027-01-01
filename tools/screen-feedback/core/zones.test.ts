import assert from "node:assert/strict";
import { test } from "node:test";

import { sharesAfterPull, wayOfZones } from "./zones.ts";

test("only a whole side with enough room has all zones at once", () => {
  for (const [form, width, height, way] of [
    ["left", 378, 476, "down"],
    ["right", 378, 475, undefined],
    ["bottom", 896, 300, "across"],
    ["bottom", 895, 300, undefined],
    ["bottom-right", 1280, 800, undefined],
    ["loose", 1280, 800, undefined],
    ["sheet", 1280, 800, undefined],
  ] as const) {
    assert.equal(wayOfZones(form, { width, height }, 14), way, `${form} ${width} ${height}`);
  }
});

test("an edge gives one zone what it takes from the other, down to the least size", () => {
  const from = { sizes: [300, 100], shares: [60, 20], least: 80 } as const;
  assert.deepEqual(sharesAfterPull({ ...from, by: -100 }), [40, 40]);
  assert.deepEqual(sharesAfterPull({ ...from, by: 1000 }), [64, 16]);
  assert.deepEqual(sharesAfterPull({ ...from, by: -1000 }), [16, 64]);
  assert.deepEqual(sharesAfterPull({ ...from, by: 0, least: 300 }), [40, 40]);
});

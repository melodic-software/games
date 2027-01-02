import assert from "node:assert/strict";
import test from "node:test";

import { type PlacementSettings, placeLabels, type Rect } from "./index.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const page: Rect = { x: 0, y: 0, width: 800, height: 600 };
const settings: PlacementSettings = { gap: 8, returnGap: 120 };
const priceTag = { width: 80, height: 20 };

const distanceApart = (a: Rect, b: Rect): number =>
  Math.max(a.x - b.x - b.width, b.x - a.x - a.width, a.y - b.y - b.height, b.y - a.y - a.height);
const isOnPage = ({ x, y, width, height }: Rect): boolean =>
  x >= 0 && y >= 0 && x + width <= page.width && y + height <= page.height;

test("a price tag that nothing disturbs stays where it was wanted", () => {
  const tag = { ...priceTag, x: 20, y: 30 };
  const picture = { x: 300, y: 200, width: 200, height: 200 };
  assert.deepEqual(placeLabels([tag], { boundary: page, protectedArea: picture }, settings), [
    { ...tag, isOffProtectedArea: false },
  ]);
});

test("a price tag on the picture moves above it, and beside it where there is no room above", () => {
  const tag = { ...priceTag, x: 360, y: 380 };
  const placeBeside = (picture: Rect) =>
    placeLabels([tag], { boundary: page, protectedArea: picture }, settings)[0];
  assert.deepEqual(placeBeside({ x: 300, y: 200, width: 200, height: 250 }), {
    ...tag,
    y: 172,
    isOffProtectedArea: true,
  });
  assert.equal(placeBeside({ x: 300, y: 10, width: 200, height: 580 })?.x, 508);
  assert.equal(placeBeside({ x: 300, y: 10, width: 480, height: 580 })?.x, 212);
  assert.equal(placeBeside({ x: 10, y: 10, width: 780, height: 500 })?.y, 518);
});

test("a price tag returns only after the picture has moved well away", () => {
  const tag = { ...priceTag, x: 360, y: 300 };
  const isOffAfter = (isOffProtectedArea: boolean, distance: number) =>
    placeLabels(
      [{ ...tag, isOffProtectedArea }],
      { boundary: page, protectedArea: { x: 300, y: 320 + distance, width: 200, height: 100 } },
      settings,
    )[0]?.isOffProtectedArea;
  assert.equal(isOffAfter(true, 20), true);
  assert.equal(isOffAfter(false, 20), false);
  assert.equal(isOffAfter(true, 121), false);
});

test("a price tag wanted beyond the edge moves off the picture as it does at the edge", () => {
  const picture = { x: 0, y: 200, width: 200, height: 200 };
  const placeFrom = (x: number) =>
    placeLabels([{ ...priceTag, x, y: 380 }], { boundary: page, protectedArea: picture }, settings);
  const atTheEdge = placeFrom(0);
  assert.equal(atTheEdge[0]?.isOffProtectedArea, true);
  assert.deepEqual(placeFrom(-200), atTheEdge);
});

test("a label that has no free place is left out, and the others keep theirs", () => {
  const shelf = { x: 0, y: 0, width: 100, height: 50 };
  const tag = { ...priceTag, x: 10, y: 10 };
  const placed = placeLabels([tag, tag, tag], { boundary: shelf }, { gap: 2, returnGap: 2 });
  assert.deepEqual(
    placed.map((label) => label !== undefined),
    [true, false, false],
  );
});

test("town names never cover each other, the protected lake or the border of the map", () => {
  const random = mulberry32(42);
  const between = (low: number, high: number): number => low + random() * (high - low);
  let moved = 0;
  for (let round = 0; round < 500; round += 1) {
    const lake = {
      x: between(-100, 700),
      y: between(-100, 500),
      width: between(20, 400),
      height: between(20, 400),
    };
    const names = Array.from({ length: 8 }, () => ({
      x: between(-100, 850),
      y: between(-100, 650),
      width: between(30, 160),
      height: between(10, 40),
      isOffProtectedArea: random() < 0.5,
    }));
    const placed = placeLabels(names, { boundary: page, protectedArea: lake }, settings).filter(
      (label) => label !== undefined,
    );
    assert.equal(placed.length, names.length, `round ${round}`);
    for (const [index, label] of placed.entries()) {
      assert.ok(isOnPage(label), `round ${round}: ${JSON.stringify(label)}`);
      for (const other of [lake, ...placed.slice(0, index)]) {
        assert.ok(distanceApart(label, other) > settings.gap - 1e-9, `round ${round}`);
      }
      moved += Number(label.x !== names[index]?.x || label.y !== names[index]?.y);
    }
  }
  assert.ok(moved > 500);
});

test("no free place on a fine grid lies nearer to the wanted one than the chosen place", () => {
  const random = mulberry32(5);
  for (let round = 0; round < 60; round += 1) {
    const names = Array.from({ length: 5 }, () => ({
      x: 300 + random() * 120,
      y: 250 + random() * 60,
      width: 40 + random() * 80,
      height: 20,
    }));
    const placed = placeLabels(names, { boundary: page }, settings);
    const last = placed.at(-1);
    const wanted = names.at(-1);
    assert.ok(last !== undefined && wanted !== undefined);
    const chosen = Math.hypot(last.x - wanted.x, last.y - wanted.y);
    for (let x = wanted.x - chosen; x <= wanted.x + chosen; x += 4) {
      for (let y = wanted.y - chosen; y <= wanted.y + chosen; y += 4) {
        const isNearer = Math.hypot(x - wanted.x, y - wanted.y) < chosen - 1e-6;
        const isFree = placed
          .slice(0, -1)
          .every((other) => other && distanceApart({ ...wanted, x, y }, other) >= settings.gap);
        assert.ok(!(isNearer && isFree), `round ${round}: ${x}, ${y} is free and nearer`);
      }
    }
  }
});

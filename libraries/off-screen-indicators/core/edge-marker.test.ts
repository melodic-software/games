import assert from "node:assert/strict";
import test from "node:test";

import { edgeMarkerFor } from "./index.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const photo = { width: 800, height: 600 };
const margin = 40;
const markerFor = (point: Parameters<typeof edgeMarkerFor>[0]) =>
  edgeMarkerFor(point, photo, { margin });

test("a landmark in view needs no marker", () => {
  for (const [x, y] of [
    [400, 300],
    [41, 41],
    [759, 559],
  ] as const) {
    assert.equal(markerFor({ x, y, isInFront: true, bearing: 0 }), undefined);
  }
});

test("a flag behind the camera stands on its real side, not on the mirrored one", () => {
  const right = markerFor({ x: 100, y: 300, isInFront: false, bearing: 2 });
  const left = markerFor({ x: 700, y: 300, isInFront: false, bearing: -2 });
  assert.equal(right?.x, 760);
  assert.equal(left?.x, 40);
});

test("a flag behind the camera gets a marker even when its projection falls into the view", () => {
  const marker = markerFor({ x: 400, y: 300, isInFront: false, bearing: Math.PI });
  assert.ok(marker !== undefined);
  assert.ok(Math.abs(marker.x - 400) < 1e-6 && Math.abs(marker.y - 560) < 1e-6);
});

test("the marker of a landmark in front lies on the line to it, on the edge, and points at it", () => {
  const random = mulberry32(7);
  let markers = 0;
  for (let round = 0; round < 2000; round += 1) {
    const point = { x: random() * 4000 - 1600, y: random() * 3000 - 1200 };
    const marker = markerFor({ ...point, isInFront: true, bearing: 0 });
    const isInView = point.x >= 40 && point.x <= 760 && point.y >= 40 && point.y <= 560;
    assert.equal(marker === undefined, isInView, JSON.stringify(point));
    if (marker === undefined) {
      continue;
    }
    markers += 1;
    const fromEdge = Math.min(marker.x - 40, 760 - marker.x, marker.y - 40, 560 - marker.y);
    assert.ok(Math.abs(fromEdge) < 1e-6, `${fromEdge} from the edge`);
    const distance = Math.hypot(point.x - marker.x, point.y - marker.y);
    assert.ok(Math.abs(marker.x + Math.cos(marker.angle) * distance - point.x) < 1e-6);
    assert.ok(Math.abs(marker.y + Math.sin(marker.angle) * distance - point.y) < 1e-6);
  }
  assert.ok(markers > 500);
});

test("the marker of a flag on the horizon does not jump while the camera turns once around", () => {
  const focalLength = 400;
  const markerAt = (bearing: number) =>
    markerFor({
      x: 400 + focalLength * Math.tan(bearing),
      y: 300,
      isInFront: Math.cos(bearing) > 0,
      bearing,
    });
  const step = 0.001;
  let previous = markerAt(1);
  for (let bearing = 1 + step; bearing < 2 * Math.PI - 1; bearing += step) {
    const marker = markerAt(bearing);
    assert.ok(marker !== undefined && previous !== undefined);
    assert.ok(Math.hypot(marker.x - previous.x, marker.y - previous.y) < 5, `at ${bearing}`);
    previous = marker;
  }
});

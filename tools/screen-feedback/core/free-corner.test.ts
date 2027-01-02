import assert from "node:assert/strict";
import test from "node:test";

import { freeCorner, riseAbove } from "./free-corner.ts";

const places = { size: { width: 300, height: 400 }, room: { width: 1200, height: 800 } };

test("a thing starts where it wants to, unless that corner is to be kept clear", () => {
  assert.equal(freeCorner("bottom-right", undefined, places), "bottom-right");
  const atRight = { x: 1000, y: 700, width: 200, height: 100 };
  assert.equal(freeCorner("bottom-right", atRight, places), "bottom-left");
  assert.equal(freeCorner("bottom-left", atRight, places), "bottom-left");
  const wholeFoot = { x: 0, y: 700, width: 1200, height: 100 };
  assert.equal(freeCorner("bottom-right", wholeFoot, places), "top-right");
  const allButOne = { x: 300, y: 0, width: 900, height: 800 };
  assert.equal(freeCorner("top-right", allButOne, places), "top-left");
  const everything = { x: 0, y: 0, width: 1200, height: 800 };
  assert.equal(freeCorner("bottom-right", everything, places), "bottom-right");
});

test("what lies along the foot rises above the place to be kept clear, if there is room", () => {
  const room = { x: 0, y: 0, width: 390, height: 844 };
  const field = { x: 39, y: 748, width: 318, height: 96 };
  assert.equal(riseAbove(field, 116, room), 96);
  assert.equal(riseAbove(undefined, 116, room), 0);
  assert.equal(riseAbove({ ...field, y: 100 }, 116, room), 0);
  assert.equal(riseAbove({ ...field, y: 100, height: 744 }, 116, room), 0);
});

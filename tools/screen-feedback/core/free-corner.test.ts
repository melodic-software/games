import assert from "node:assert/strict";
import test from "node:test";

import { freeCorner } from "./free-corner.ts";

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

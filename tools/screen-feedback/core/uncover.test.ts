import assert from "node:assert/strict";
import { test } from "node:test";

import { scrollThatUncovers } from "./uncover.ts";

const panel = { x: 900, y: 400, width: 370, height: 390 };
const sheet = { x: 0, y: 420, width: 360, height: 320 };
const thing = (x: number, y: number, height = 40) => ({ x, y, width: 100, height });

test("a mark that can be seen whole moves nothing", () => {
  assert.equal(scrollThatUncovers(thing(20, 500), [panel], 800), 0);
  assert.equal(scrollThatUncovers(thing(1000, 300), [panel], 800), 0);
});

test("a mark under a window goes to the middle of the larger free part", () => {
  assert.equal(scrollThatUncovers(thing(1000, 500), [panel], 800), 320);
  assert.equal(scrollThatUncovers(thing(20, 600), [sheet], 740), 410);
  const above = { ...sheet, y: 0 };
  assert.equal(scrollThatUncovers(thing(20, 100), [above], 740), 120 - 530);
});

test("of a mark that is higher than the free part the beginning is seen", () => {
  assert.equal(scrollThatUncovers(thing(20, 300, 900), [sheet], 740), 288);
});

test("nothing moves where a window leaves no room", () => {
  const whole = { x: 0, y: 10, width: 360, height: 730 };
  assert.equal(scrollThatUncovers(thing(20, 300), [whole], 740), 0);
});

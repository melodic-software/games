import assert from "node:assert/strict";
import test from "node:test";

import { besidePlace } from "./place-beside.ts";

const window = { left: 0, top: 0, right: 1000, bottom: 600 };
type Stretch = readonly [from: number, to: number];
const isApart = (one: Stretch, other: Stretch): boolean => one[1] <= other[0] || other[1] <= one[0];

test("a card stands below or above what is around a thing when there is no room at its sides", () => {
  const narrow = { left: 0, top: 0, right: 390, bottom: 800 };
  const thing = { left: 200, right: 250, top: 110, bottom: 150 };
  const note = { left: 100, right: 340, top: 160, bottom: 230 };
  const card = { width: 294, height: 150 };
  const below = besidePlace(card, { things: [thing, note], room: narrow, gap: 8 });
  assert.deepEqual([below.hidden, below.top], [0, 238]);
  const upsideDown = [thing, note].map(({ top, bottom, ...sides }) => ({
    ...sides,
    top: 800 - bottom,
    bottom: 800 - top,
  }));
  const [first = thing, ...others] = upsideDown;
  const above = besidePlace(card, { things: [first, ...others], room: narrow, gap: 8 });
  assert.deepEqual([above.hidden, above.top], [0, 800 - 238 - card.height]);
});

test("The card of a coat covered the coat, the person beside it and the keys below.", () => {
  const card = { width: 300, height: 500 };
  const coat = { left: 380, right: 480, top: 250, bottom: 420 };
  const wearer = { left: 350, right: 500, top: 100, bottom: 560 };
  const neighbor = { left: 560, right: 700, top: 100, bottom: 560 };
  const things = [coat, wearer, neighbor] as const;
  const { left, top, hidden } = besidePlace(card, { things, room: window, gap: 16 });
  assert.equal(hidden, 0);
  assert.ok(isApart([left, left + card.width], [wearer.left, wearer.right]));
  assert.ok(top >= 16 && top + card.height <= 584);
});

test("In a narrow window the card lay over the bar at the bottom, so a press on the bar hit the card.", () => {
  const phone = { left: 0, top: 0, right: 360, bottom: 740 };
  const card = { width: 296, height: 123 };
  const key = { left: 189, right: 337, top: 90, bottom: 156 };
  const bar = { left: 0, right: 360, top: 690, bottom: 740 };
  const { top, hidden } = besidePlace(card, { things: [key, bar], room: phone, gap: 8 });
  assert.equal(hidden, 0);
  assert.equal(top, key.bottom + 8);
});

test("a free place beside a thing comes before a nearer one below it", () => {
  const card = { width: 100, height: 50 };
  const wide = { left: 300, right: 700, top: 275, bottom: 325 };
  const { left, hidden } = besidePlace(card, { things: [wide], room: window, gap: 16 });
  assert.equal(hidden, 0);
  assert.ok(isApart([left, left + card.width], [wide.left, wide.right]));
});

test("a card says so when it cannot help hiding a thing", () => {
  const filled = { left: 0, right: 1000, top: 0, bottom: 600 };
  const card = { width: 400, height: 600 };
  const { left, hidden } = besidePlace(card, { things: [filled], room: window, gap: 16 });
  assert.ok(left >= 16 && left + card.width <= 984);
  assert.ok(hidden > 0.35);
});

test("in a narrow window a card stands below its key, not at the far top that is free too", () => {
  const phone = { left: 0, top: 0, right: 360, bottom: 740 };
  const card = { width: 296, height: 122 };
  const key = { left: 34, right: 167, top: 368, bottom: 442 };
  const bar = { left: 0, right: 360, top: 692, bottom: 740 };
  const { top } = besidePlace(card, { things: [key, bar], room: phone, gap: 8 });
  assert.equal(top, key.bottom + 8);
});

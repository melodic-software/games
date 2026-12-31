import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import type { Box } from "./contracts.ts";
import {
  badgeSize,
  type CalloutPlace,
  type CalloutToPlace,
  isClearlyOver,
  moveCallouts,
  placeCallouts,
} from "./place-callouts.ts";
import type { Point } from "./shapes.ts";

const window = { width: 1280, height: 800 };
const card = { width: 220, height: 110 };
const panel: Box = { x: 860, y: 400, width: 408, height: 388 };
const button = (x: number, y: number): Box => ({ x, y, width: 90, height: 30 });
const at = (...targets: readonly Box[]): CalloutToPlace[] =>
  targets.map((target, index) => ({ id: String(index), target, card }));
const none = { taken: [], content: [] };
const kindsOf = (places: ReadonlyMap<string, CalloutPlace>): string[] =>
  [...places.values()].map((place) => place.is);

test("with room, each callout has its card beside what it points to", () => {
  const inWrongOrder = at(button(600, 700), button(600, 40), button(600, 400), button(600, 200));
  const places = placeCallouts({ window, callouts: inWrongOrder, ...none });
  assert.deepEqual(kindsOf(places), ["card", "card", "card", "card"]);
  const longest = [...places.values()].map((place) =>
    place.is === "card" ? place.line[0].x - place.line[1].x : Number.NaN,
  );
  assert.deepEqual(longest, [28, 28, 28, 28]);
});

test("cards for things at the end of the window go up, not out of it", () => {
  const callouts = at(button(600, 760), button(600, 725), button(600, 690));
  assert.deepEqual(kindsOf(placeCallouts({ window, callouts, ...none })), ["card", "card", "card"]);
});

test("where a card would hide a key, or its line would run across one, there is a badge", () => {
  const callouts = at(button(600, 400));
  const wall = { y: 250, width: 90, height: 330 };
  const keys = [
    { x: 505, ...wall },
    { x: 695, ...wall },
  ];
  assert.deepEqual(kindsOf(placeCallouts({ window, callouts, taken: [], content: keys })), [
    "badge",
  ]);
  const [left] = keys;
  const places = placeCallouts({ window, callouts, taken: [], content: [left ?? panel] });
  const place = places.get("0");
  assert.ok(place?.is === "card" && place.box.x > 690, "the other side is free");
});

test("a badge is better than a line across the page", () => {
  // Why: only far away there is room, and nothing lies under the line that would lead there.
  const wall = (x: number, y: number, height: number): Box => ({ x, y, width: 230, height });
  const kindsBetween = (space: number): string[] => {
    const callouts = at({ x: 8, y: 400, width: 100, height: 30 });
    const content = Array.from({ length: space }, (_, index) => [
      wall(116 + index * 230, 0, 390),
      wall(116 + index * 230, 440, 360),
    ]);
    return kindsOf(placeCallouts({ window, callouts, taken: [], content: content.flat() }));
  };
  assert.deepEqual(kindsBetween(0), ["card"]);
  assert.deepEqual(kindsBetween(4), ["badge"]);
});

test("in a narrow place a card stands at the edge, below others or not at all", () => {
  const placesIn = (width: number, ...targets: readonly Box[]) => [
    ...placeCallouts({
      window: { width, height: 800 },
      callouts: at(...targets),
      ...none,
    }).values(),
  ];
  const [atEdge] = placesIn(560, button(230, 300));
  assert.ok(
    atEdge?.is === "card" && atEdge.box.x === 560 - 8 - card.width,
    "less than its usual gap",
  );
  const [upper, lower] = placesIn(700, button(20, 300), button(20, 310));
  assert.ok(upper?.is === "card" && lower?.is === "card");
  assert.equal(lower.box.y, upper.box.y + card.height + 8);
});

test("a card goes below what is in its way", () => {
  const content = [
    { x: 300, y: 0, width: 290, height: 800 },
    { x: 715, y: 330, width: 300, height: 100 },
  ];
  const callouts = at(button(600, 400));
  const [place] = placeCallouts({ window, callouts, taken: [], content }).values();
  assert.ok(place?.is === "card");
  assert.deepEqual([place.box.x, place.box.y], [722, 438]);
});

test("a badge leaves the words of its own thing in view, also between small keys", () => {
  // Why: these are the keys "Sort" and "Print" of a page in a window of a phone, with the text above them.
  const sort = { x: 16, y: 135, width: 55, height: 30 };
  const print = { x: 79, y: 135, width: 59, height: 30 };
  const [ofSort, ofPrint] = [
    { x: 27, y: 139, width: 33, height: 21 },
    { x: 90, y: 139, width: 37, height: 21 },
  ];
  const text = { x: 16, y: 97, width: 217, height: 19 };
  const table = { x: 17, y: 182, width: 326, height: 330 };
  const readable = [ofSort, ofPrint, text, table];
  const keys = [sort, print].map((key) => ({ ...key, isFrame: true }));
  const badgeOn = (target: Box, size: number, more: readonly Box[] = []): Box => {
    const [place] = placeCallouts({
      window: { width: size, height: 740 },
      callouts: [{ id: "A", target, card: undefined }],
      taken: [],
      content: [...keys, ...readable, ...more],
    }).values();
    assert.ok(place?.is === "badge");
    return { ...place.at, width: badgeSize, height: badgeSize };
  };
  for (const target of [sort, print, text]) {
    const badge = badgeOn(target, 360);
    assert.ok(
      readable.every((one) => isApart(badge, one)),
      JSON.stringify(badge),
    );
  }
  assert.ok(isApart(badgeOn(sort, 360), print), "it would seem to belong to the next key");
  const around = [
    { x: 0, y: 0, width: 360, height: 134 },
    { x: 0, y: 166, width: 360, height: 574 },
    { x: 72, y: 134, width: 288, height: 32 },
    { x: 0, y: 134, width: 15, height: 32 },
  ];
  assert.ok(isApart(badgeOn(sort, 360, around), ofSort), "without any room");
  const [words, picture] = [
    { x: 0, y: 100, width: 360, height: 30 },
    { x: 0, y: 170, width: 360, height: 570 },
  ];
  const wall = { x: 72, y: 130, width: 288, height: 40 };
  const badge = badgeOn(sort, 360, [words, picture, wall, { ...wall, x: 0, width: 15 }]);
  assert.ok(
    [words, wall].every((one) => isApart(badge, one)),
    "better a small part of a picture",
  );
});

test("a badge stands beside its thing when that hides nothing, else on its corner", () => {
  const target = button(600, 400);
  const keys = [
    { x: 380, y: 0, width: 190, height: 800 },
    { x: 722, y: 0, width: 190, height: 800 },
  ];
  const badgeWith = (...more: readonly Box[]): Point | undefined => {
    const content = [...keys, ...more];
    const [place] = placeCallouts({ window, callouts: at(target), taken: [], content }).values();
    return place?.is === "badge" ? place.at : undefined;
  };
  assert.deepEqual(badgeWith(), { x: 694, y: 403 });
  const both = [button(692, 400), button(508, 400)];
  assert.deepEqual(badgeWith(...both), { x: 664, y: 388 });
});

test("while the page moves, callouts go along, and those that would leave are counted", () => {
  const targets = [button(600, 300), button(600, 700), button(300, 40)];
  const small = at(...targets).map((one, index) =>
    index === 1 ? { ...one, card: undefined } : one,
  );
  const places = placeCallouts({ window, callouts: small, ...none });
  assert.deepEqual(kindsOf(places), ["card", "badge", "card"]);
  const mapOf = (boxes: readonly Box[]) =>
    new Map(boxes.map((box, index) => [String(index), box] as const));
  const movedBy = (down: number, taken: readonly Box[] = []) => {
    const now = mapOf(targets.map((box) => ({ ...box, y: box.y - down })));
    return moveCallouts(places, { window, taken, was: mapOf(targets), now });
  };
  assert.deepEqual(movedBy(0), places);
  const up = movedBy(50);
  assert.deepEqual(kindsOf(up), ["card", "badge", "away"]);
  const [before, after] = [places.get("0"), up.get("0")];
  assert.ok(before?.is === "card" && after?.is === "card");
  assert.deepEqual(after.box, { ...before.box, y: before.box.y - 50 });
  assert.deepEqual(
    after.line.map(({ y }) => y),
    before.line.map(({ y }) => y - 50),
  );
  assert.deepEqual(kindsOf(movedBy(50, [after.box])), ["away", "badge", "away"], "under a panel");
  const seen = new Map([...mapOf(targets)].slice(0, 1));
  const onlyFirst = moveCallouts(places, { window, taken: [], was: mapOf(targets), now: seen });
  assert.deepEqual(kindsOf(onlyFirst), ["card", "away", "away"], "not in view any more");
});

test("a mark means a callout only when it clearly lies on it", () => {
  const box: Box = { x: 617, y: 187, width: 238, height: 68 };
  const over = (x: number, y: number, width: number, height: number): boolean =>
    isClearlyOver({ x, y, width, height }, box);
  assert.ok(over(610, 180, 250, 80), "around it");
  assert.ok(over(610, 180, 140, 80), "around more than half of it");
  assert.ok(over(700, 200, 40, 20), "around some of its words");
  assert.ok(over(600, 220, 260, 0), "a straight stroke through it");
  assert.ok(over(700, 200, 0, 0), "the end of an arrow");
  assert.ok(!over(494, 190, 125, 58), "it reaches 2 px into it");
  assert.ok(!over(480, 150, 157, 112), "only the box around a stroke touches it");
  assert.ok(!over(500, 180, 230, 80), "around less than half of it");
  assert.ok(!over(494, 190, 120, 58), "beside it");
});

test("what is under the panel or out of the window is only counted", () => {
  const callouts = at(button(900, 500), button(600, 900), button(600, -80));
  const places = placeCallouts({ window, callouts, taken: [panel], content: [] });
  assert.deepEqual(kindsOf(places), ["away", "away", "away"]);
});

const boxes = (most: number): fc.Arbitrary<Box[]> =>
  fc.array(
    fc.record({
      x: fc.integer({ min: -60, max: 1500 }),
      y: fc.integer({ min: -100, max: 900 }),
      width: fc.integer({ min: 4, max: 500 }),
      height: fc.integer({ min: 4, max: 200 }),
    }),
    { maxLength: most },
  );
const cards = fc.record({
  width: fc.integer({ min: 120, max: 300 }),
  height: fc.integer({ min: 50, max: 250 }),
});
const sceneOf = fc.record({
  window: fc.record({
    width: fc.integer({ min: 320, max: 1500 }),
    height: fc.integer({ min: 300, max: 1000 }),
  }),
  targets: boxes(7),
  sizes: fc.array(cards, { minLength: 7, maxLength: 7 }),
  taken: boxes(2),
  content: boxes(5),
});

// Why: the sides of a box that a browser measures are not its own properties.
const measured = (box: Box): Box => Object.create(box) as Box;
const isApart = (one: Box, other: Box): boolean =>
  one.x + one.width <= other.x ||
  other.x + other.width <= one.x ||
  one.y + one.height <= other.y ||
  other.y + other.height <= one.y;
const hasPart = (outer: Box, { x, y }: Point): boolean =>
  x > outer.x && x < outer.x + outer.width && y > outer.y && y < outer.y + outer.height;
const pointsOn = ([from, to]: readonly [Point, Point]): Point[] =>
  Array.from({ length: 101 }, (_, step) => ({
    x: from.x + ((to.x - from.x) * step) / 100,
    y: from.y + ((to.y - from.y) * step) / 100,
  }));
const isOver = (line: readonly [Point, Point], box: Box): boolean =>
  pointsOn(line).some((point) => hasPart(box, point));
function changesOrder(one: readonly [Point, Point], other: readonly [Point, Point]): boolean {
  const heightAt = ([from, to]: readonly [Point, Point], x: number): number =>
    from.y + ((to.y - from.y) * (x - from.x)) / (to.x - from.x);
  const from = Math.max(...[one, other].map(([a, b]) => Math.min(a.x, b.x)));
  const to = Math.min(...[one, other].map(([a, b]) => Math.max(a.x, b.x)));
  const [first, last] = [from, to].map((x) => heightAt(one, x) - heightAt(other, x));
  return from < to && (first ?? 0) * (last ?? 0) < 0;
}
const sizeOfBadge = { width: badgeSize, height: badgeSize };
function shared(one: Box, other: Box): Box {
  const [x, y] = [Math.max(one.x, other.x), Math.max(one.y, other.y)];
  return {
    x,
    y,
    width: Math.min(one.x + one.width, other.x + other.width) - x,
    height: Math.min(one.y + one.height, other.y + other.height) - y,
  };
}
const isInside = ({ width, height }: typeof window, box: Box): boolean =>
  box.x >= 0 && box.y >= 0 && box.x + box.width <= width && box.y + box.height <= height;
const pairsOf = <One>(all: readonly One[]): [One, One][] =>
  all.flatMap((one, index) => all.slice(index + 1).map((other): [One, One] => [one, other]));

test("on any page cards and lines keep apart, stand in order and stay in the window", async () => {
  let cardsSeen = 0;
  await fc.assert(
    fc.property(sceneOf, ({ window: size, targets, sizes, taken, content }) => {
      const callouts = targets.map((target, index) => ({
        id: String(index),
        target,
        card: sizes[index] ?? card,
      }));
      const places = placeCallouts({
        window: size,
        callouts,
        taken: taken.map(measured),
        content: content.map(measured),
      });
      assert.equal(places.size, targets.length);
      const shown = callouts.flatMap(({ id, target }) => {
        const place = places.get(id);
        return place?.is === "card" ? [{ ...place, target }] : [];
      });
      cardsSeen += shown.length;
      const badges = [...places.values()].flatMap((place) =>
        place.is === "badge" ? [{ ...place.at, width: badgeSize, height: badgeSize }] : [],
      );
      const standing = [...shown.map(({ box }) => box), ...badges];
      for (const { id, target } of callouts) {
        const place = places.get(id);
        const words = place?.is === "badge" ? content.filter((one) => !isApart(one, target)) : [];
        const own = words.map((one) => shared(one, target));
        const badge = { x: 0, y: 0, ...(place?.is === "badge" && place.at), ...sizeOfBadge };
        assert.ok(
          own.every((one) => isApart(badge, one)),
          "a badge hides the words of its thing",
        );
      }
      assert.ok(standing.every((box) => isInside(size, box)));
      assert.ok(pairsOf(standing).every(([one, other]) => isApart(one, other)));
      assert.ok(standing.every((box) => taken.every((one) => isApart(box, one))));
      for (const { box, line, target } of shown) {
        assert.ok(isApart(box, target), "a card leaves in view what it points to");
        const isAroundTarget = (one: Box): boolean => !isApart(one, target);
        const others = content.filter((one) => !isAroundTarget(one));
        assert.ok(others.every((one) => isApart(box, one) && !isOver(line, one)));
        assert.ok(shown.every((one) => !isOver(line, one.box)));
      }
      for (const [one, other] of pairsOf(shown)) {
        assert.ok(!changesOrder(one.line, other.line), "two lines cross");
        const sides = [one, other].map(({ box, line }) => box.x === line[0].x);
        const middles = [one, other].map(({ target, box }) => {
          const [top, end] = [Math.max(target.y, 0), target.y + target.height];
          return [(top + Math.min(end, size.height)) / 2, box.y] as const;
        });
        const [[first = 0, firstTop = 0] = [], [second = 0, secondTop = 0] = []] = middles;
        if (sides[0] === sides[1] && first !== second) {
          assert.equal(first < second, firstTop < secondTop, "a side is not in order");
        }
      }
    }),
    // Why: the same scenes each time, so that a check that passed does not fail without a change.
    { seed: 8, numRuns: 2000 },
  );
  assert.ok(cardsSeen > 1000, `only ${cardsSeen} cards were placed`);
});

import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import type { Box } from "./contracts.ts";
import {
  badgeSize,
  type CalloutPlace,
  type CalloutToPlace,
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
  const callouts = at({ x: 8, y: 300, width: 500, height: 30 });
  const things = [{ x: 520, y: 0, width: 420, height: 800 }];
  const places = placeCallouts({ window, callouts, taken: [], content: things });
  assert.deepEqual(kindsOf(places), ["badge"]);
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

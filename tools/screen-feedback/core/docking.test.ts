import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import {
  afterDoubleClick,
  afterDrop,
  afterGoingTo,
  afterResize,
  boxOf,
  corners,
  type DockedPlace,
  freeRoom,
  isDrag,
  type Kept,
  type Landing,
  landingOf,
  type Moving,
  opensUp,
  type Place,
  previewOf,
  type Room,
  roomTaken,
  type Shown,
  sides,
} from "./docking.ts";
import type { Box, Point } from "./shapes.ts";

const dockedPlaces: readonly DockedPlace[] = [...corners, ...sides, "mark"];
const places: readonly Place[] = [...dockedPlaces, "loose"];

const whole = { x: 0, y: 0, width: 1000, height: 800 };
const room: Room = { whole, free: whole, textSize: 10 };
const kept: Kept = {
  place: "bottom-right",
  lastPlace: "bottom-right",
  x: 0,
  y: 0,
  width: 30,
  height: 40,
  sideWidth: 35,
  bottomHeight: 30,
  sheetHeight: 50,
  isFolded: false,
};
const shown: Shown = {
  leastInTextSizes: { width: 20, height: 10 },
  contentHeight: 250,
  isAside: false,
  isFitted: false,
  isSheet: false,
};
const low = { ...kept, isFolded: true };
const barShown = { ...shown, contentHeight: 40 };
const sheetShown = { ...shown, isSheet: true };
const nobody = new Map<DockedPlace, string>();
const box = (x: number, y: number, width: number, height: number): Box => ({
  x,
  y,
  width,
  height,
});

const pixels = (min: number, max: number) => fc.integer({ min, max });
const textSizes = (max: number) => pixels(0, 10 * max).map((tenths) => tenths / 10);
const pointAround = fc.record({ x: pixels(-500, 4500), y: pixels(-500, 3000) });
const anyKept: fc.Arbitrary<Kept> = fc.record({
  place: fc.constantFrom(...places),
  lastPlace: fc.constantFrom(...dockedPlaces),
  x: pixels(-500, 4500),
  y: pixels(-500, 3000),
  width: textSizes(200),
  height: fc.oneof(fc.constant(0), textSizes(200)),
  sideWidth: textSizes(200),
  bottomHeight: textSizes(200),
  sheetHeight: textSizes(200),
  isFolded: fc.boolean(),
});
const anyShown: fc.Arbitrary<Shown> = fc.record(
  {
    leastInTextSizes: fc.record({
      width: textSizes(40),
      height: textSizes(40),
    }),
    contentHeight: pixels(0, 4000),
    isAside: fc.boolean(),
    isFitted: fc.boolean(),
    isSheet: fc.boolean(),
    markPoint: pointAround,
  },
  {
    requiredKeys: ["leastInTextSizes", "contentHeight", "isAside", "isFitted", "isSheet"],
  },
);
const anyRoom: fc.Arbitrary<Room> = fc
  .record({
    whole: fc.record({
      x: pixels(0, 100),
      y: pixels(0, 100),
      width: pixels(320, 3840),
      height: pixels(256, 2160),
    }),
    left: pixels(0, 2700),
    right: pixels(0, 2700),
    bottom: pixels(0, 2160),
    textSize: pixels(10, 32),
  })
  .map(({ whole: { x, y, width, height }, left, right, bottom, textSize }) => ({
    whole: { x, y, width, height },
    free: freeRoom({ x, y, width, height }, [
      { side: "left", ...box(x, y, Math.min(left, width), height) },
      {
        side: "right",
        ...box(x + width - Math.min(right, width), y, right, height),
      },
      {
        side: "bottom",
        ...box(x, y + height - Math.min(bottom, height), width, bottom),
      },
    ]),
    textSize,
  }));
const anyMoving: fc.Arbitrary<Moving> = fc.record(
  {
    hand: pointAround,
    box: fc.record({
      x: pixels(-500, 4500),
      y: pixels(-500, 3000),
      width: pixels(0, 4000),
      height: pixels(0, 3000),
    }),
    home: fc.record({
      x: pixels(0, 3000),
      y: pixels(0, 2000),
      width: pixels(0, 800),
      height: pixels(0, 800),
    }),
    areSidesAllowed: fc.boolean(),
  },
  { requiredKeys: ["hand", "box", "areSidesAllowed"] },
);
const anyTaken = fc
  .uniqueArray(fc.constantFrom(...dockedPlaces))
  .map((taken) => new Map(taken.map((place) => [place, `the window at ${place}`])));

const roundingError = 1e-6;
const isWithin = (one: Box, other: Box): boolean =>
  one.x >= other.x - roundingError &&
  one.y >= other.y - roundingError &&
  one.x + one.width <= other.x + other.width + roundingError &&
  one.y + one.height <= other.y + other.height + roundingError;

test("whatever is kept, the box lies in the room", async () => {
  await fc.assert(
    fc.property(anyKept, anyShown, anyRoom, (one, now, any) => {
      assert.ok(isWithin(boxOf(one, now, any), any.whole));
    }),
    { numRuns: 2000 },
  );
});

test("a window is as wide as it needs whenever the room has that width between its gaps", async () => {
  await fc.assert(
    fc.property(anyKept, anyShown, anyRoom, (one, now, any) => {
      const needed = Math.min(now.leastInTextSizes.width * any.textSize, any.whole.width - 24);
      assert.ok(boxOf(one, now, any).width >= needed);
    }),
  );
});

test("no landing is a place that another window has taken", async () => {
  await fc.assert(
    fc.property(anyMoving, anyRoom, anyTaken, (moving, any, taken) => {
      const landing = landingOf(moving, any, taken);
      assert.ok(landing.place === "home" || landing.place === "loose" || !taken.has(landing.place));
    }),
    { numRuns: 1000 },
  );
});

test("a window that may not go to a side never lands at one", async () => {
  await fc.assert(
    fc.property(anyMoving, anyRoom, (moving, any) => {
      const { place } = landingOf({ ...moving, areSidesAllowed: false }, any, nobody);
      assert.ok(!sides.some((side) => side === place));
    }),
  );
});

test("the box after a drop is the box of the preview, and only a loose landing has no preview", async () => {
  await fc.assert(
    fc.property(anyKept, anyShown, anyRoom, anyMoving, anyTaken, (one, now, any, moving, taken) => {
      const landing = landingOf(moving, any, taken);
      const after = boxOf(afterDrop(one, landing), now, any);
      const isLoose = landing.place === "loose";
      assert.deepEqual(previewOf(landing, one, now, any), isLoose ? undefined : after);
    }),
    { numRuns: 1000 },
  );
});

test("a new room size never changes the kept state, so the old room shows the old box again", async () => {
  await fc.assert(
    fc.property(anyKept, anyShown, anyRoom, anyRoom, (one, now, before, meanwhile) => {
      const unchangeable = Object.freeze(one);
      const old = boxOf(unchangeable, now, before);
      boxOf(unchangeable, now, meanwhile);
      roomTaken(unchangeable, now, meanwhile);
      opensUp(unchangeable, now, meanwhile);
      assert.deepEqual(boxOf(unchangeable, now, before), old);
    }),
  );
});

test("moving a window never changes a kept size, in no room", async () => {
  const sizesOf = ({ width, height, sideWidth, bottomHeight, sheetHeight }: Kept) => ({
    width,
    height,
    sideWidth,
    bottomHeight,
    sheetHeight,
  });
  await fc.assert(
    fc.property(
      anyKept,
      anyShown,
      anyRoom,
      anyMoving,
      fc.constantFrom(...places),
      (one, now, any, moving, place) => {
        for (const moved of [
          afterDrop(one, landingOf(moving, any, nobody)),
          afterGoingTo(place, one, now, any),
          afterDoubleClick(one, now, any, nobody),
        ]) {
          assert.deepEqual(sizesOf(moved), sizesOf(one));
        }
      },
    ),
  );
});

test("the free room is the whole without the windows at its sides", () => {
  assert.deepEqual(freeRoom(whole, []), whole);
  assert.deepEqual(
    freeRoom(whole, [
      { side: "left", ...box(0, 0, 200, 800) },
      { side: "right", ...box(900, 0, 100, 800) },
      { side: "bottom", ...box(0, 500, 1000, 300) },
    ]),
    box(200, 0, 700, 500),
  );
  assert.deepEqual(
    freeRoom(whole, [
      { side: "left", ...box(0, 0, 700, 800) },
      { side: "right", ...box(300, 0, 700, 800) },
    ]),
    box(700, 0, 0, 800),
  );
});

test("every place has its box", () => {
  const boxes: Record<Place, Box> = {
    "bottom-right": box(688, 388, 300, 400),
    "bottom-left": box(12, 388, 300, 400),
    "top-right": box(688, 12, 300, 400),
    "top-left": box(12, 12, 300, 400),
    left: box(0, 0, 350, 800),
    right: box(650, 0, 350, 800),
    bottom: box(0, 500, 1000, 300),
    mark: box(120, 90, 300, 400),
    loose: box(70, 60, 300, 400),
  };
  for (const place of places) {
    const one = { ...kept, place, x: 70, y: 60 };
    assert.deepEqual(boxOf(one, { ...shown, markPoint: { x: 120, y: 90 } }, room), boxes[place]);
  }
  assert.deepEqual(boxOf({ ...kept, place: "mark", x: 70, y: 60 }, shown, room), boxes.loose);
});

test("a corner lies in the free room, but a window that needs more keeps its least width", () => {
  const besideLeft = { ...room, free: box(400, 0, 600, 800) };
  const nearlyFull = { ...room, free: box(900, 0, 100, 800) };
  assert.equal(boxOf({ ...kept, place: "top-left" }, shown, besideLeft).x, 412);
  assert.equal(boxOf({ ...kept, width: 90 }, shown, besideLeft).width, 576);
  assert.deepEqual(
    boxOf({ ...kept, place: "top-left" }, shown, nearlyFull),
    box(800, 12, 200, 400),
  );
});

test("a loose window is held in the room and keeps its point", () => {
  const away = { ...kept, place: "loose", x: 950, y: -40 } as const;
  assert.deepEqual(boxOf(away, shown, room), box(700, 0, 300, 400));
  const wider = { ...room, whole: { ...whole, width: 2000 } };
  assert.equal(boxOf(away, shown, wider).x, 950);
});

test("a window is never wider or higher than its place allows, nor smaller than its least", () => {
  const huge = {
    ...kept,
    width: 500,
    height: 500,
    sideWidth: 500,
    bottomHeight: 500,
    sheetHeight: 500,
  };
  const tiny = {
    ...kept,
    width: 1,
    height: 1,
    sideWidth: 1,
    bottomHeight: 1,
    sheetHeight: 1,
  };
  assert.deepEqual(boxOf(huge, shown, room), box(12, 12, 976, 776));
  assert.deepEqual(boxOf(tiny, shown, room), box(788, 688, 200, 100));
  assert.equal(boxOf({ ...huge, place: "left" }, shown, room).width, 700);
  assert.equal(boxOf({ ...tiny, place: "left" }, shown, room).width, 200);
  assert.equal(boxOf({ ...huge, place: "bottom" }, shown, room).height, 680);
  assert.equal(boxOf({ ...tiny, place: "bottom" }, shown, room).height, 100);
  assert.deepEqual(boxOf(huge, sheetShown, room), box(0, 120, 1000, 680));
  assert.deepEqual(boxOf(tiny, sheetShown, room), box(0, 700, 1000, 100));
});

test("a sheet has its own kept height, whatever place the window has beneath it", () => {
  for (const place of places) {
    assert.deepEqual(boxOf({ ...kept, place }, sheetShown, room), box(0, 300, 1000, 500));
  }
});

test("in a low room what stands at the bottom may be 26 text sizes high, but never more than the room", () => {
  const huge = { ...kept, place: "bottom", bottomHeight: 500 } as const;
  const low = (height: number) => ({ ...room, whole: { ...whole, height } });
  assert.equal(boxOf(huge, shown, low(280)).height, 260);
  assert.equal(boxOf(huge, shown, low(256)).height, 256);
});

test("a window that needs more width than a side may have still gets it, up to the whole room", () => {
  const needing = (width: number) => ({
    ...shown,
    leastInTextSizes: { width, height: 10 },
  });
  const atLeft = { ...kept, place: "left" } as const;
  assert.equal(boxOf(atLeft, needing(80), room).width, 800);
  assert.equal(boxOf(atLeft, needing(120), room).width, 1000);
  assert.equal(boxOf(kept, needing(120), room).width, 976);
});

test("folded, aside, fitted or without a kept height, a window is as high as its content", () => {
  const heights = (one: Kept, now: Shown) =>
    (["top-left", "left", "bottom"] as const).map(
      (place) => boxOf({ ...one, place }, now, room).height,
    );
  assert.deepEqual(heights(low, barShown), [40, 40, 40]);
  assert.deepEqual(heights(kept, { ...barShown, isAside: true }), [40, 40, 40]);
  assert.deepEqual(heights(kept, { ...barShown, isFitted: true }), [40, 800, 300]);
  assert.deepEqual(heights({ ...kept, height: 0 }, barShown), [40, 800, 300]);
  assert.deepEqual(boxOf(low, { ...sheetShown, contentHeight: 40 }, room), box(0, 760, 1000, 40));
  assert.deepEqual(heights(low, { ...shown, contentHeight: 5000 }), [776, 800, 800]);
});

test("only a window at a side takes room, and a low one only at the bottom", () => {
  const takes = (one: Kept, now: Shown) =>
    places.filter((place) => roomTaken({ ...one, place }, now, room) !== undefined);
  assert.deepEqual(takes(kept, shown), sides);
  assert.deepEqual(takes(low, shown), ["bottom"]);
  assert.deepEqual(takes(kept, { ...shown, isAside: true }), ["bottom"]);
  assert.deepEqual(takes(kept, sheetShown), []);
  assert.deepEqual(roomTaken({ ...kept, place: "right" }, shown, room), {
    side: "right",
    ...box(650, 0, 350, 800),
  });
});

test("a sheet, any bottom place and a loose window without room below open up", () => {
  const upFrom = (now: Shown) => places.filter((place) => opensUp({ ...kept, place }, now, room));
  assert.deepEqual(upFrom(shown), ["bottom-right", "bottom-left", "bottom"]);
  assert.deepEqual(upFrom(sheetShown), places);
  const looseAt = (y: number, isFolded: boolean) =>
    opensUp({ ...kept, place: "loose", y, isFolded }, barShown, room);
  assert.deepEqual([looseAt(400, true), looseAt(401, true)], [false, true]);
  assert.deepEqual([looseAt(400, false), looseAt(401, false)], [false, true]);
  assert.equal(opensUp({ ...low, place: "loose", height: 0, y: 701 }, barShown, room), true);
});

test("a window aside opens the same way as it will when it is no longer aside", () => {
  const aside = { ...barShown, isAside: true };
  const loose = { ...kept, place: "loose" } as const;
  assert.equal(opensUp({ ...loose, y: 401 }, aside, room), true);
  assert.equal(opensUp({ ...loose, y: 400 }, aside, room), false);
});

test("a drag begins after 4 pixels, and at a side after 24", () => {
  const start = { x: 5, y: 5 };
  const begins = (across: number, place: Place) => isDrag(start, { x: 5 + across, y: 5 }, place);
  for (const place of places) {
    const least = sides.some((side) => side === place) ? 24 : 4;
    assert.deepEqual([begins(least - 1, place), begins(least, place)], [false, true]);
  }
});

const middle = box(300, 200, 300, 400);
const landingAt = (x: number, y: number, more: Partial<Moving> = {}, taken = nobody): Landing =>
  landingOf({ hand: { x, y }, box: middle, areSidesAllowed: true, ...more }, room, taken);

test("a hand near an edge lands at a side, and near the end of an edge in a corner", () => {
  const landings: readonly (readonly [number, number, Place])[] = [
    [28, 400, "left"],
    [29, 400, "loose"],
    [-50, 400, "left"],
    [972, 400, "right"],
    [971, 400, "loose"],
    [500, 772, "bottom"],
    [500, 771, "loose"],
    [500, 5, "loose"],
    [10, 130, "top-left"],
    [10, 131, "left"],
    [10, 669, "left"],
    [10, 670, "bottom-left"],
    [990, 130, "top-right"],
    [990, 670, "bottom-right"],
    [130, 790, "bottom-left"],
    [131, 790, "bottom"],
    [870, 790, "bottom-right"],
  ];
  for (const [x, y, place] of landings) {
    assert.equal(landingAt(x, y).place, place, `${x} ${y}`);
  }
});

test("the end of a short edge is a quarter of it", () => {
  const short = { ...room, whole: { ...whole, height: 400 } };
  const at = (y: number) =>
    landingOf({ hand: { x: 5, y }, box: middle, areSidesAllowed: true }, short, nobody).place;
  assert.deepEqual(
    [at(100), at(101), at(299), at(300)],
    ["top-left", "left", "left", "bottom-left"],
  );
});

test("where sides are not allowed, a hand at an edge still reaches the corners", () => {
  const noSides = { areSidesAllowed: false };
  assert.equal(landingAt(5, 400, noSides).place, "loose");
  assert.equal(landingAt(5, 20, noSides).place, "top-left");
  assert.equal(landingAt(5, 400, { ...noSides, box: box(15, 20, 300, 400) }).place, "top-left");
});

test("a box within 56 pixels of its point in a corner lands there, in the nearest one", () => {
  const withBox = (x: number, y: number, height = 400) =>
    landingAt(500, 300, { box: box(x, y, 300, height) }).place;
  assert.deepEqual([withBox(68, 12), withBox(69, 12)], ["top-left", "loose"]);
  assert.deepEqual([withBox(688, 332), withBox(688, 331)], ["bottom-right", "loose"]);
  assert.equal(withBox(688, 20, 750), "top-right");
  const besideLeft = { ...room, free: box(400, 0, 600, 800) };
  const moving = {
    hand: { x: 500, y: 300 },
    box: box(420, 20, 300, 400),
    areSidesAllowed: true,
  };
  assert.equal(landingOf(moving, besideLeft, nobody).place, "top-left");
});

test("a hand in the home box lands at home before anywhere else, and that changes nothing", () => {
  const home = box(0, 0, 40, 40);
  assert.deepEqual(landingAt(20, 20, { home }), { place: "home" });
  assert.equal(landingAt(20, 41, { home }).place, "top-left");
  assert.equal(afterDrop(low, { place: "home" }), low);
  assert.deepEqual(previewOf({ place: "home" }, kept, shown, room), boxOf(kept, shown, room));
});

test("a taken place gives a loose landing and the name of the window that has it", () => {
  const taken = new Map<DockedPlace, string>([["left", "Tuning"]]);
  assert.deepEqual(landingAt(5, 400, {}, taken), {
    place: "loose",
    x: 300,
    y: 200,
    takenBy: "Tuning",
  });
  assert.deepEqual(landingAt(500, 400, {}, taken), {
    place: "loose",
    x: 300,
    y: 200,
  });
});

test("a loose landing keeps the point from the top left of the room, wherever the room is", () => {
  const moved = { ...room, whole: { ...whole, x: 40, y: 30 } };
  const moving = {
    hand: { x: 500, y: 300 },
    box: middle,
    areSidesAllowed: true,
  };
  const landing = landingOf(moving, moved, nobody);
  assert.deepEqual(landing, { place: "loose", x: 260, y: 170 });
  assert.deepEqual(boxOf(afterDrop(kept, landing), shown, moved), middle);
});

test("after a drop the window remembers its last docked place, and a side unfolds it", () => {
  const loose = afterDrop({ ...low, place: "left" }, { place: "loose", x: 7, y: 8 });
  assert.deepEqual(loose, {
    ...low,
    place: "loose",
    lastPlace: "left",
    x: 7,
    y: 8,
  });
  assert.equal(afterDrop(loose, { place: "loose", x: 1, y: 2 }).lastPlace, "left");
  for (const place of dockedPlaces) {
    const isFolded = !sides.some((side) => side === place);
    assert.deepEqual(afterDrop(low, { place }), {
      ...low,
      place,
      lastPlace: place,
      isFolded,
    });
  }
});

test("going to a docked place is the same as a drop there", () => {
  for (const place of dockedPlaces) {
    assert.deepEqual(afterGoingTo(place, low, shown, room), afterDrop(low, { place }));
  }
});

test("a window comes loose at its old point, and the first time 48 pixels toward the middle", () => {
  const before = { ...kept, x: 0, y: 9 };
  assert.deepEqual(afterGoingTo("loose", before, shown, room), {
    ...before,
    place: "loose",
  });
  const moved = {
    ...room,
    whole: { ...whole, x: 40, y: 30 },
    free: { ...whole, x: 40, y: 30 },
  };
  const { x, y, place, lastPlace } = afterGoingTo("loose", kept, shown, moved);
  assert.deepEqual([place, lastPlace], ["loose", "bottom-right"]);
  assert.ok(x < 688 && y < 388);
  assert.ok(Math.abs(Math.hypot(688 - x, 388 - y) - 48) < roundingError);
  assert.ok(Math.abs((688 - x) * 188 - (388 - y) * 338) < roundingError);
  const atMiddle = { ...shown, markPoint: { x: 340, y: 200 } };
  const near = afterGoingTo("loose", { ...kept, place: "mark" }, atMiddle, room);
  assert.deepEqual([near.x, near.y], [350, 200]);
  const loose = { ...kept, place: "loose" } as const;
  assert.equal(afterGoingTo("loose", loose, shown, room), loose);
});

test("a double click docks a loose window at its last place, else in the first free corner", () => {
  const loose = {
    ...kept,
    place: "loose",
    lastPlace: "left",
    x: 7,
    y: 8,
  } as const;
  const clicked = (...taken: readonly DockedPlace[]) =>
    afterDoubleClick(loose, shown, room, new Map(taken.map((place) => [place, "Tuning"])));
  assert.equal(clicked().place, "left");
  assert.equal(clicked("left").place, "bottom-right");
  assert.equal(clicked("left", "bottom-right", "bottom-left").place, "top-right");
  assert.equal(clicked("left", ...corners), loose);
  assert.deepEqual(
    afterDoubleClick(kept, shown, room, nobody),
    afterGoingTo("loose", kept, shown, room),
  );
});

test("a resize keeps only what its place shows, in text sizes with one decimal", () => {
  const resized = box(100, 90, 333, 444);
  const expected: Record<Place, Partial<Kept>> = {
    "bottom-right": { width: 33.3, height: 44.4 },
    "bottom-left": { width: 33.3, height: 44.4 },
    "top-right": { width: 33.3, height: 44.4 },
    "top-left": { width: 33.3, height: 44.4 },
    left: { sideWidth: 33.3 },
    right: { sideWidth: 33.3 },
    bottom: { bottomHeight: 44.4 },
    mark: { width: 33.3, height: 44.4 },
    loose: { width: 33.3, height: 44.4, x: 60, y: 60 },
  };
  const moved = { ...room, whole: { ...whole, x: 40, y: 30 } };
  for (const place of places) {
    const one = { ...kept, place };
    assert.deepEqual(afterResize(one, resized, shown, moved), {
      ...one,
      ...expected[place],
    });
  }
  assert.equal(
    afterResize(kept, box(0, 0, 333, 400), shown, { ...room, textSize: 16 }).width,
    20.8,
  );
});

test("a height of the content stays so until the hand moves it by 2 pixels", () => {
  const heightAfter = (one: Kept, height: number, now = shown) =>
    afterResize(one, box(0, 0, 333, height), now, room).height;
  const asContent = { ...kept, height: 0 };
  assert.deepEqual([heightAfter(asContent, 251), heightAfter(asContent, 252)], [0, 25.2]);
  assert.equal(heightAfter(kept, 251, { ...shown, isFitted: true }), 40);
  assert.equal(heightAfter(kept, 401), 40.1);
  assert.equal(heightAfter(kept, 0), 0.1);
  const lowAtBottom = { ...low, place: "bottom" } as const;
  assert.equal(afterResize(lowAtBottom, box(0, 0, 1000, 251), shown, room), lowAtBottom);
});

test("a sheet pulled below 80 % of its least height folds, and one pulled up unfolds", () => {
  const pulled = (one: Kept, height: number, now: Shown) =>
    afterResize(one, box(0, 0, 1000, height), now, room);
  const folded = { ...sheetShown, contentHeight: 40 };
  assert.deepEqual(pulled(kept, 79, sheetShown), low);
  assert.deepEqual(pulled(kept, 80, sheetShown), { ...kept, sheetHeight: 8 });
  assert.deepEqual(pulled(kept, 321, sheetShown), {
    ...kept,
    sheetHeight: 32.1,
  });
  assert.equal(pulled(low, 52, folded), low);
  assert.deepEqual(pulled(low, 53, folded), kept);
  assert.deepEqual(pulled(low, 300, folded), { ...kept, sheetHeight: 30 });
});

test("a window shows the size that the hand gave it, as exactly as one decimal can", async () => {
  await fc.assert(
    fc.property(
      fc.constantFrom(...corners, "mark" as const, "loose" as const),
      pixels(200, 900),
      pixels(100, 700),
      pixels(10, 20),
      (place, width, height, textSize) => {
        const any = { ...room, textSize };
        const now = { ...shown, leastInTextSizes: { width: 5, height: 5 } };
        const at: Point = { x: 20, y: 20 };
        const after = afterResize({ ...kept, place }, { ...at, width, height }, now, any);
        const shownBox = boxOf(after, now, any);
        const most = textSize / 20 + roundingError;
        assert.ok(Math.abs(shownBox.width - width) <= most);
        assert.ok(Math.abs(shownBox.height - height) <= most);
      },
    ),
  );
});

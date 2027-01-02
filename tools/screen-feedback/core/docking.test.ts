import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import {
  beginsDrag,
  corners,
  dockAt,
  floatFrom,
  keptInside,
  landing,
  type Position,
  placedApart,
  pulled,
  sides,
  sizeToKeep,
  towardsMiddle,
} from "./docking.ts";
import type { Box, Point } from "./shapes.ts";

const room = { x: 0, y: 0, width: 1280, height: 800 };
const size = { width: 300, height: 200 };
const middle = { x: 500, y: 300, ...size };
const docks: readonly Position[] = [...corners, ...sides];
const landsAt = (hand: Point, box: Box = middle, positions = docks): Position =>
  landing({ hand, box, room, positions });

test("the hand means the side at an edge, and the corner near its end", () => {
  const lands: readonly (readonly [Point, Position])[] = [
    [{ x: 5, y: 400 }, "left"],
    [{ x: 1275, y: 400 }, "right"],
    [{ x: 640, y: 795 }, "bottom"],
    [{ x: 5, y: 100 }, "top-left"],
    [{ x: 1275, y: 700 }, "bottom-right"],
    [{ x: 100, y: 795 }, "bottom-left"],
    [{ x: 5, y: 131 }, "left"],
    [{ x: 640, y: 5 }, "floating"],
    [{ x: 640, y: 400 }, "floating"],
  ];
  assert.deepEqual(
    lands.map(([hand]) => landsAt(hand)),
    lands.map(([, position]) => position),
  );
});

test("a window that is near its corner falls into it, wherever the hand is", () => {
  const nearTopRight = { x: 1280 - 300 - 12 - 30, y: 12 + 30, ...size };
  const hand = { x: 900, y: 60 };
  assert.equal(landsAt(hand, nearTopRight), "top-right");
  assert.equal(landsAt(hand, { ...nearTopRight, y: 12 + 50 }), "floating");
});

test("over the panel the hand means the panel, also where a corner is near", () => {
  const panel = { x: 968, y: 488, ...size };
  const lands = (hand: Point): Position =>
    landing({ hand, box: middle, room, positions: docks, panel });
  assert.equal(lands({ x: 1260, y: 680 }), "panel");
  assert.equal(lands({ x: 1275, y: 300 }), "right");
  assert.equal(beginsDrag("panel", { x: 12, y: 0 }), false);
  assert.equal(beginsDrag("panel", { x: 13, y: 0 }), true);
});

test("beside a side that is taken, a corner begins where the free room does", () => {
  const box = { x: 1280 - 400 - 300 - 12 - 20, y: 800 - 200 - 12 - 20, ...size };
  const hand = { x: 700, y: 600 };
  assert.equal(landing({ hand, box, room, positions: docks }), "floating");
  const taken = (): { readonly right: number } => ({ right: 400 });
  assert.equal(landing({ hand, box, room, positions: docks, taken }), "bottom-right");
});

test("no two windows stand in one corner, and the first keeps its own", async () => {
  const position = fc.constantFrom<Position>(...docks, "floating", "panel", "mark");
  await fc.assert(
    fc.property(fc.array(position, { maxLength: 4 }), (wanted) => {
      const placed = placedApart(wanted);
      const inCorners = placed.filter((one) => corners.some((corner) => corner === one));
      assert.equal(new Set(inCorners).size, inCorners.length);
      assert.equal(placed[0], wanted[0]);
      const isSettled = new Set(wanted).size === wanted.length;
      assert.ok(!isSettled || placed.every((one, at) => one === wanted[at]));
    }),
    { seed: 7 },
  );
});

test("nothing lands at a position that is not offered", async () => {
  const point = fc.record({ x: fc.integer({ max: 1300 }), y: fc.integer({ max: 820 }) });
  await fc.assert(
    fc.property(point, point, fc.subarray([...docks]), (hand, at, positions) => {
      const position = landsAt(hand, { ...at, ...size }, positions);
      assert.ok(position === "floating" || positions.includes(position));
    }),
    { seed: 7, numRuns: 2000 },
  );
});

test("a click is no drag, and a side holds a window longer than a corner", () => {
  assert.equal(beginsDrag("top-left", { x: 3, y: 2 }), false);
  assert.equal(beginsDrag("top-left", { x: 4, y: 2 }), true);
  assert.equal(beginsDrag("left", { x: 20, y: 5 }), false);
  assert.equal(beginsDrag("left", { x: 25, y: 0 }), true);
});

test("a floating window remembers its last dock, and a side shows the whole window", () => {
  const at = { x: 20.4, y: 30.6 };
  assert.deepEqual(floatFrom("left", at), {
    position: "floating",
    x: 20,
    y: 31,
    lastDockPosition: "left",
  });
  assert.deepEqual(floatFrom("floating", at), { position: "floating", x: 20, y: 31 });
  assert.deepEqual(dockAt("right"), { position: "right", isCollapsed: false });
  assert.deepEqual(dockAt("top-left"), { position: "top-left" });
});

test("a window that floats without a drag moves toward the middle", () => {
  assert.deepEqual(towardsMiddle({ x: 968, y: 588, ...size }, room), { x: 920, y: 540 });
  assert.deepEqual(towardsMiddle({ x: 12, y: 12, ...size }, room), { x: 60, y: 60 });
});

test("a window is held in the room, and one that is larger than it begins at its start", () => {
  assert.deepEqual(keptInside({ x: 1200, y: -20 }, middle, room), { x: 980, y: 0 });
  assert.deepEqual(keptInside({ x: 50, y: 50 }, { ...middle, width: 1400 }, room), { x: 0, y: 50 });
  assert.deepEqual(keptInside({ x: 1200, y: -20 }, middle, room, 12), { x: 968, y: 12 });
});

test("a pulled edge moves, and the one across from it stays", () => {
  const by = { x: -40, y: 30 };
  const topLeft = pulled(middle, { across: -1, down: -1 }, by);
  assert.deepEqual(topLeft, { x: 460, y: 330, width: 340, height: 170 });
  const right = pulled(middle, { across: 1, down: 0 }, by);
  assert.deepEqual(right, { ...middle, width: 260 });
});

test("only the pulled measure is kept, by its name at that position and in units of the text", () => {
  const box = { x: 10.2, y: 20, width: 330, height: 164 };
  const [wider, higher] = [{ across: 1, down: 0 } as const, { across: 0, down: -1 } as const];
  assert.deepEqual(sizeToKeep("top-left", box, wider, 16), { width: 20.6 });
  assert.deepEqual(sizeToKeep("left", box, wider, 16), { sideWidth: 20.6 });
  assert.deepEqual(sizeToKeep("top-left", box, higher, 16), { height: 10.3 });
  assert.deepEqual(sizeToKeep("bottom", box, higher, 16), { bottomHeight: 10.3 });
  assert.deepEqual(sizeToKeep("sheet", box, higher, 16), { sheetHeight: 10.3 });
  assert.deepEqual(sizeToKeep("floating", box, wider, 16), { width: 20.6, x: 10, y: 20 });
});

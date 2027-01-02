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

test("where windows have no room beside each other, each keeps an end to take it by", () => {
  const small = { left: 0, top: 0, right: 640, bottom: 400 };
  const card = { width: 322, height: 290 };
  const mark = { left: 60, right: 180, top: 200, bottom: 240 };
  const files = { left: 12, right: 236, top: 229, bottom: 388 };
  const panel = { left: 236, right: 628, top: 146, bottom: 388 };
  const grips = [
    { left: 57, right: 156, top: 241, bottom: 265 },
    { left: 250, right: 480, top: 158, bottom: 182 },
  ];
  const things = [mark, files, panel] as const;
  const freeEnds = ({ left }: { left: number }): number[] =>
    grips.map((grip) => Math.max(left - grip.left, grip.right - left - card.width));
  const without = besidePlace(card, { things, room: small, gap: 8 });
  assert.ok(Math.min(...freeEnds(without)) < 44, "what hides least hides a whole grip");
  const placed = besidePlace(card, { things, room: small, gap: 8, grips });
  assert.ok(Math.min(...freeEnds(placed)) >= 44, String(freeEnds(placed)));
});

test("with large text a card gets lower to leave the other windows and a note clear", () => {
  const wide = { left: 0, top: 0, right: 1280, bottom: 800 };
  const mark = { left: 28, right: 160, top: 130, bottom: 185 };
  const note = { left: 186, right: 567, top: 126, bottom: 205 };
  const files = { left: 12, right: 527, top: 525, bottom: 788 };
  const panel = { left: 644, right: 1268, top: 185, bottom: 788 };
  const card = { width: 515, height: 700 };
  const least = { width: 358, height: 291 };
  const around = (clear: readonly [typeof mark, ...(typeof mark)[]]) =>
    ({ things: [mark, ...clear], room: wide, gap: 8, clear, least }) as const;
  const covers = (all: readonly (typeof mark)[], place: ReturnType<typeof besidePlace>) =>
    all.filter(
      ({ left, right, top, bottom }) =>
        !isApart([left, right], [place.left, place.left + place.width]) &&
        !isApart([top, bottom], [place.top, place.top + place.height]),
    );
  const withoutNote = besidePlace(card, around([panel, files]));
  assert.deepEqual(covers([panel, files], withoutNote), []);
  assert.deepEqual([withoutNote.width, withoutNote.height], [515, 509]);
  const between = besidePlace(card, around([panel, files, note]));
  assert.deepEqual(covers([panel, files, note], between), []);
  assert.deepEqual([between.width, between.height], [515, 304]);

  const lowQuestion = { ...panel, top: 587 };
  const above = besidePlace(card, around([lowQuestion, files, note]));
  assert.deepEqual(covers([lowQuestion, files, note], above), []);
  assert.deepEqual([above.width, above.height], [515, 571]);
});

test("where not all can stay clear, the first does", () => {
  const thing = { left: 0, right: 10, top: 0, bottom: 10 };
  const first = { left: 500, right: 1000, top: 0, bottom: 600 };
  const second = { left: 0, right: 500, top: 200, bottom: 600 };
  const clear = [first, second];
  const { left, width, height } = besidePlace(
    { width: 400, height: 400 },
    { things: [thing, ...clear], room: window, gap: 0, clear, least: { width: 300, height: 300 } },
  );
  assert.ok(left + width <= first.left);
  assert.equal(height, 400);
});

test("A card that was lower than its least size did not go where only it fits.", () => {
  const thing = { left: 500, right: 600, top: 300, bottom: 400 };
  const clear = [
    { left: 0, right: 1000, top: 200, bottom: 600 },
    { left: 400, right: 1000, top: 0, bottom: 200 },
  ];
  const { left, top, width, height } = besidePlace(
    { width: 300, height: 150 },
    { things: [thing, ...clear], room: window, gap: 0, clear, least: { width: 300, height: 250 } },
  );
  assert.ok(left + width <= 400 && top + height <= 200, `${left}, ${top}`);
  assert.deepEqual([width, height], [300, 150]);
});

test("a card keeps its size where the first thing cannot stay clear of it", () => {
  const first = { left: 200, right: 1000, top: 100, bottom: 600 };
  const second = { left: 0, right: 200, top: 300, bottom: 600 };
  const around = { things: [second, first], room: window, gap: 0, clear: [first, second] } as const;
  const card = { width: 400, height: 400 };
  const { width, height } = besidePlace(card, { ...around, least: { width: 300, height: 200 } });
  assert.deepEqual({ width, height }, card);
});

test("where windows cannot stay clear, the keys in their heads still do", () => {
  const small = { left: 0, top: 0, right: 640, bottom: 400 };
  const mark = { left: 12, right: 150, top: 220, bottom: 300 };
  const files = { left: 12, right: 236, top: 229, bottom: 388 };
  const panel = { left: 236, right: 628, top: 146, bottom: 388 };
  const key = (left: number, top: number) => ({ left, right: left + 28, top, bottom: top + 28 });
  const keys = [
    key(485, 156),
    key(520, 156),
    key(555, 156),
    key(590, 156),
    key(165, 239),
    key(200, 239),
  ];
  const clear = [panel, files];
  const least = { width: 224, height: 182 };
  const around = { things: [mark, panel, files], room: small, gap: 8, clear, least } as const;
  const card = { width: 322, height: 290 };
  const isOver = (one: typeof mark, { left, top, width, height }: ReturnType<typeof besidePlace>) =>
    !isApart([one.left, one.right], [left, left + width]) &&
    !isApart([one.top, one.bottom], [top, top + height]);
  const without = besidePlace(card, around);
  assert.ok(
    keys.some((one) => isOver(one, without)),
    "the keys alone do not matter",
  );
  const placed = besidePlace(card, { ...around, keys });
  assert.deepEqual(
    keys.filter((one) => isOver(one, placed)),
    [],
  );
  assert.ok(placed.width >= least.width && placed.height >= least.height);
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

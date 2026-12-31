import assert from "node:assert/strict";
import test from "node:test";

import {
  alphaOf,
  type Box,
  hasGradientToSeeThrough,
  type Line,
  least,
  linesOf,
  outOf,
  shared,
  slack,
} from "./text-boxes.ts";
import { classifyTextFaults } from "./text-fault-audit.ts";
import {
  cutPixels,
  type EdgeBound,
  fieldCutPixels,
  type HidingBound,
  hasWordsOutsideBrackets,
  isLonelyLine,
  isTornWithoutDash,
  type MeasuredField,
  type MeasuredPage,
  type MeasuredText,
  type OverlapCandidate,
  overlapArea,
  spillPixels,
} from "./text-fault-rules.ts";

function makeRng(seed: number) {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const range = (low: number, high: number): number => low + next() * (high - low);
  const integer = (low: number, high: number): number =>
    Math.floor(low + next() * (high - low + 1));
  return { next, range, integer };
}

function randomBox(rng: ReturnType<typeof makeRng>, maxOrigin = 400, maxSize = 200): Box {
  const left = rng.range(0, maxOrigin);
  const top = rng.range(0, maxOrigin);
  return {
    left,
    right: left + rng.range(4, maxSize),
    top,
    bottom: top + rng.range(4, maxSize),
  };
}

function randomLine(rng: ReturnType<typeof makeRng>, maxOrigin = 400, maxSize = 200): Line {
  return { ...randomBox(rng, maxOrigin, maxSize), words: rng.integer(1, 6) };
}

function measuredTextOf(overrides: Partial<MeasuredText> = {}): MeasuredText {
  return {
    nodeId: 1,
    where: "div.card",
    text: "Hello world",
    toTranslate: "Hello world",
    words: [{ word: "Hello", boxes: [{ left: 10, right: 60, top: 10, bottom: 26 }] }],
    rollerId: undefined,
    isStuck: false,
    hidingBoxes: [],
    edgeBoxes: [],
    buttonId: undefined,
    buttonBox: undefined,
    keyBoxes: [],
    ...overrides,
  };
}

const wordPattern = /[A-Za-z]{2,}/;
const translation = { testLanguage: "en-XA", wordPattern };

test("box intersection is commutative, idempotent, and bounded by both inputs", () => {
  const rng = makeRng(0x10203040);
  for (let trial = 0; trial < 200; trial += 1) {
    const first = randomBox(rng);
    const second = randomBox(rng);
    const both = shared(first, second);
    assert.deepEqual(both, shared(second, first));
    assert.deepEqual(shared(first, first), first);
    if (least(both) >= 0) {
      assert.ok(both.left >= first.left && both.left >= second.left);
      assert.ok(both.right <= first.right && both.right <= second.right);
      assert.ok(both.top >= first.top && both.top >= second.top);
      assert.ok(both.bottom <= first.bottom && both.bottom <= second.bottom);
      assert.ok(least(both) <= Math.min(least(first), least(second)) + 1e-9);
    }
  }
});

test("cutPixels respects containment bounds and monotonicity under shrinking or scrolling", () => {
  const rng = makeRng(0x51a7c0de);
  for (let trial = 0; trial < 150; trial += 1) {
    const windowBox: Box = { left: 0, top: 0, right: 1200, bottom: 900 };
    const lineCount = rng.integer(1, 5);
    const lines = Array.from({ length: lineCount }, () => randomLine(rng, 200, 120));
    const minLeft = Math.min(...lines.map((line) => line.left));
    const maxRight = Math.max(...lines.map((line) => line.right));
    const minTop = Math.min(...lines.map((line) => line.top));
    const maxBottom = Math.max(...lines.map((line) => line.bottom));
    const enclosing: Box = {
      left: minLeft - rng.range(1, 40),
      right: maxRight + rng.range(1, 40),
      top: minTop - rng.range(1, 40),
      bottom: maxBottom + rng.range(1, 40),
    };
    const safeBound: HidingBound = {
      box: enclosing,
      rolls: false,
      rollsDown: false,
      clientWidth: enclosing.right - enclosing.left,
      clientHeight: enclosing.bottom - enclosing.top,
    };
    assert.ok(cutPixels(lines, [safeBound], windowBox, false) <= 0);
    for (const line of lines) {
      const { across, down } = outOf(line, enclosing);
      assert.ok(across <= 0 && down <= 0);
    }

    const baseContainer = randomBox(rng, 250, 200);
    const shrinkRight = rng.range(0, 80);
    const shrinkBottom = rng.range(0, 80);
    const smallerContainer: Box = {
      left: baseContainer.left,
      right: baseContainer.right - shrinkRight,
      top: baseContainer.top,
      bottom: baseContainer.bottom - shrinkBottom,
    };
    const baseBound: HidingBound = {
      box: baseContainer,
      rolls: false,
      rollsDown: false,
      clientWidth: 200,
      clientHeight: 200,
    };
    const smallerBound: HidingBound = { ...baseBound, box: smallerContainer };
    const rollingBound: HidingBound = { ...baseBound, rolls: true, rollsDown: true };

    const baseCut = cutPixels(lines, [baseBound], windowBox, false);
    const smallerCut = cutPixels(lines, [smallerBound], windowBox, false);
    const rollingCut = cutPixels(lines, [rollingBound], windowBox, false);
    const rollingWindowCut = cutPixels(lines, [baseBound], windowBox, true);

    assert.ok(smallerCut >= baseCut - 1e-9);
    assert.ok(rollingCut <= baseCut + 1e-9);
    assert.ok(rollingWindowCut <= baseCut + 1e-9);
  }
});

test("spillPixels catches painted vertical overflow and grows monotonically on shrink", () => {
  const rng = makeRng(0x23456789);
  for (let trial = 0; trial < 150; trial += 1) {
    const line: Line = {
      left: 50,
      right: 150,
      top: 50,
      bottom: 80,
      words: 2,
    };
    const verticalSpill = rng.range(2, 60);
    const box: Box = {
      left: 40,
      right: 160,
      top: 40,
      bottom: line.bottom - verticalSpill,
    };
    const unpainted: EdgeBound = { box, isPainted: false };
    const painted: EdgeBound = { box, isPainted: true };
    assert.equal(spillPixels([line], [unpainted]), undefined);
    const initial = spillPixels([line], [painted]);
    assert.ok(initial !== undefined && initial >= verticalSpill - 1e-9);

    const tighter: EdgeBound = {
      box: { ...box, right: box.right - rng.range(0, 40), bottom: box.bottom - rng.range(0, 30) },
      isPainted: true,
    };
    const afterShrink = spillPixels([line], [tighter]);
    assert.ok(afterShrink !== undefined && afterShrink >= initial - 1e-9);
  }
});

test("fieldCutPixels and classifyTextFaults obey exact truncation threshold and monotonicity", () => {
  const rng = makeRng(0x3456789a);
  for (let trial = 0; trial < 150; trial += 1) {
    const clientWidth = rng.range(40, 400);
    const paddingLeft = rng.range(0, 15);
    const paddingRight = rng.range(0, 15);
    const room = clientWidth - paddingLeft - paddingRight;
    const delta = rng.range(-50, 80);
    const field: MeasuredField = {
      where: "form > input.bad",
      text: "Field value",
      measuredWidth: room + delta,
      clientWidth,
      paddingLeft,
      paddingRight,
    };
    const off = fieldCutPixels(field);
    assert.ok(Math.abs(off - delta) < 1e-9);
    assert.ok(fieldCutPixels({ ...field, measuredWidth: field.measuredWidth + 10 }) > off);
    assert.ok(fieldCutPixels({ ...field, clientWidth: field.clientWidth - 10 }) > off);
    assert.ok(fieldCutPixels({ ...field, paddingLeft: field.paddingLeft + 5 }) > off);

    const page: MeasuredPage = {
      lang: "en",
      windowBox: { left: 0, top: 0, right: 1280, bottom: 720 },
      windowRollsDown: false,
      texts: [],
      fields: [field],
      spoken: [],
    };
    const faults = classifyTextFaults(page, translation);
    if (delta > slack + 1e-6) {
      assert.equal(faults.length, 1);
      assert.equal(faults[0]?.kind, "cut");
      assert.equal(faults[0]?.pixels, Math.round(off));
    } else if (delta < slack - 1e-6) {
      assert.equal(faults.length, 0);
    }
  }
});

test("linesOf conserves words and bounds, and lonely or torn line rules hold", () => {
  const rng = makeRng(0x456789ab);
  for (let trial = 0; trial < 150; trial += 1) {
    const bandCount = rng.integer(1, 5);
    const boxes: Box[] = [];
    for (let band = 0; band < bandCount; band += 1) {
      const top = band * 40;
      const wordsInBand = rng.integer(1, 4);
      for (let wordIndex = 0; wordIndex < wordsInBand; wordIndex += 1) {
        const left = wordIndex * 60 + rng.range(0, 5);
        boxes.push({ left, right: left + rng.range(20, 45), top, bottom: top + 18 });
      }
    }
    const lines = linesOf(boxes);
    assert.equal(lines.length, bandCount);
    assert.equal(
      lines.reduce((sum, line) => sum + line.words, 0),
      boxes.length,
    );
    assert.equal(
      Math.min(...lines.map((line) => line.left)),
      Math.min(...boxes.map((b) => b.left)),
    );
    assert.equal(
      Math.max(...lines.map((line) => line.right)),
      Math.max(...boxes.map((b) => b.right)),
    );
    assert.equal(Math.min(...lines.map((line) => line.top)), Math.min(...boxes.map((b) => b.top)));
    assert.equal(
      Math.max(...lines.map((line) => line.bottom)),
      Math.max(...boxes.map((b) => b.bottom)),
    );

    const hasMultiWord = lines.some((line) => line.words > 1);
    const endsWithOne = lines.length > 1 && lines.at(-1)?.words === 1;
    assert.equal(isLonelyLine("Some plain Latin words", lines), hasMultiWord && endsWithOne);
    assert.equal(isLonelyLine("日本語の文章", lines), false);
  }

  for (const safeWord of ["re-enter", "either/or", "long\u00adword", "中文"]) {
    assert.equal(
      isTornWithoutDash({
        word: safeWord,
        boxes: [
          { left: 0, right: 30, top: 0, bottom: 16 },
          { left: 0, right: 30, top: 24, bottom: 40 },
        ],
      }),
      false,
    );
  }
  assert.equal(
    isTornWithoutDash({
      word: "Extraordinarily",
      boxes: [
        { left: 0, right: 50, top: 0, bottom: 16 },
        { left: 0, right: 40, top: 24, bottom: 40 },
      ],
    }),
    true,
  );
  assert.equal(
    isTornWithoutDash({
      word: "Extraordinarily",
      boxes: [
        { left: 0, right: 50, top: 10.1, bottom: 26 },
        { left: 50, right: 90, top: 10.2, bottom: 26 },
      ],
    }),
    false,
  );
});

test("overlapArea is symmetric and respects roller, sticky, and slack thresholds", () => {
  const rng = makeRng(0x56789abc);
  for (let trial = 0; trial < 150; trial += 1) {
    const firstLine = randomLine(rng, 100, 120);
    const secondLine = randomLine(rng, 100, 120);
    const one: OverlapCandidate = {
      lines: [firstLine],
      hidingBoxes: [],
      rollerId: 7,
      isStuck: false,
    };
    const other: OverlapCandidate = {
      lines: [secondLine],
      hidingBoxes: [],
      rollerId: 7,
      isStuck: false,
    };
    const forward = overlapArea(one, other);
    const backward = overlapArea(other, one);
    assert.deepEqual(forward, backward);
    const intersection = shared(firstLine, secondLine);
    if (least(intersection) > 2 * slack) {
      assert.deepEqual(forward, intersection);
    } else {
      assert.equal(forward, undefined);
    }
    assert.equal(overlapArea(one, { ...other, rollerId: 8 }), undefined);
    assert.equal(overlapArea({ ...one, isStuck: true }, other), undefined);
    assert.equal(overlapArea(one, { ...other, isStuck: true }), undefined);
  }
});

test("loose-word brackets, color codes, screen-reader-only suppression, and alpha parsing hold", () => {
  const rng = makeRng(0x6789abcd);
  const alphabet = "abcdefghijklmnopqrstuvwxyz";
  const randomWord = (): string => {
    const count = rng.integer(3, 8);
    return Array.from({ length: count }, () => alphabet[rng.integer(0, alphabet.length - 1)]).join(
      "",
    );
  };
  for (let trial = 0; trial < 100; trial += 1) {
    const first = randomWord();
    const second = randomWord();
    const hex = `#${rng.integer(0x100000, 0xffffff).toString(16)}`;
    assert.equal(
      hasWordsOutsideBrackets(`[${first}] [${second} [${first}]] ${hex}`, wordPattern),
      false,
    );
    assert.equal(hasWordsOutsideBrackets(`[${first}] ${second} ${hex}`, wordPattern), true);
  }

  const hiddenByTinyBox = measuredTextOf({
    hidingBoxes: [
      {
        box: { left: 0, right: 1, top: 0, bottom: 1 },
        rolls: false,
        rollsDown: false,
        clientWidth: 1,
        clientHeight: 1,
      },
    ],
    words: [{ word: "Extraordinarily", boxes: [{ left: 0, right: 500, top: 0, bottom: 16 }] }],
  });
  const offscreen = measuredTextOf({
    nodeId: 2,
    words: [{ word: "Away", boxes: [{ left: -2000, right: -1500, top: 10, bottom: 26 }] }],
  });
  const page: MeasuredPage = {
    lang: "en",
    windowBox: { left: 0, top: 0, right: 1280, bottom: 720 },
    windowRollsDown: false,
    texts: [hiddenByTinyBox, offscreen],
    fields: [],
    spoken: [{ where: "button", attribute: "aria-label", text: "Close" }],
  };
  assert.deepEqual(classifyTextFaults(page, translation), []);
  const pseudoFaults = classifyTextFaults({ ...page, lang: "en-XA" }, translation);
  assert.ok(pseudoFaults.every((fault) => fault.kind === "loose-word"));
  assert.equal(pseudoFaults.length, 3);

  assert.equal(alphaOf("rgb(10, 20, 30)"), 1);
  assert.equal(alphaOf("rgba(10, 20, 30, 0.25)"), 0.25);
  assert.equal(alphaOf("rgb(10 20 30 / 40%)"), 0.4);
  assert.equal(hasGradientToSeeThrough("linear-gradient(rgb(0 0 0 / 0), rgb(0 0 0 / 1))"), true);
  assert.equal(
    hasGradientToSeeThrough("linear-gradient(rgb(0 0 0 / 1), rgb(255 255 255 / 1))"),
    false,
  );
});

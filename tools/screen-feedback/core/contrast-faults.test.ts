import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import { contrastFaults } from "./contrast-faults.ts";
import { always, lookWithoutColorsByHand, page, someColorsByHand } from "./fixtures/looks.ts";
import type { Look } from "./look-rules.ts";
import { readyMade } from "./ready-made.ts";
import { valuesAtStart } from "./settings.ts";

const gray = { style: { ground: "#808080" }, scheme: "dark" } as const;
const faultsOf = (look: Partial<Look>): string[] =>
  contrastFaults(gray, { ...valuesAtStart, ...look }).map(
    ({ front, ground, seen, least }) => `${front} on ${ground}: ${seen.toFixed(1)} of ${least}`,
  );

test("without colors by hand nothing is told, whatever the page and the other values are", async () => {
  await fc.assert(
    fc.property(page, lookWithoutColorsByHand, (seen, look) => {
      assert.deepEqual(contrastFaults(seen, look), []);
    }),
    always,
  );
});

test("every ready-made theme can be read on any page", async () => {
  await fc.assert(
    fc.property(page, fc.constantFrom(...readyMade), (seen, { values }) => {
      assert.deepEqual(contrastFaults(seen, { ...valuesAtStart, ...values }), []);
    }),
    always,
  );
});

test("a theme with colors that cannot be told apart is told pair by pair, with the worst ratio", () => {
  const bad = {
    paint: "#ffffff",
    onPaint: "#ffffff",
    onPaintSoft: "#000000",
    paintDeep: "#ffffff",
    slot: "#ffffff",
    go: "#000000",
    onGo: "#333333",
    count: "#ffffff",
    onCount: "#767676",
    best: "#000000",
    usable: "#000000",
    focus: "#000000",
    sheet: "#ffffff",
    onSheet: "#000000",
    cap: "#ffffff",
  };
  assert.deepEqual(faultsOf(bad), [
    "onPaint on paint: 1.0 of 4.5",
    "onPaint on paintDeep: 1.0 of 4.5",
    "onPaint on slot: 1.0 of 4.5",
    "onGo on go: 1.7 of 4.5",
    "count on paint: 1.0 of 3",
  ]);
});

test("text at 4.5 is enough, and just below it is told", () => {
  const onWhite = (onPaint: string): string[] =>
    faultsOf({ paint: "#ffffff", paintDeep: "#ffffff", slot: "#ffffff", onPaint }).filter((one) =>
      one.startsWith("onPaint on"),
    );
  assert.deepEqual(
    [onWhite("#767676").includes("onPaint on slot: 4.5 of 4.5"), onWhite("#777777").length],
    [false, 3],
  );
});

test("every fault names something that was set by hand", async () => {
  await fc.assert(
    fc.property(page, lookWithoutColorsByHand, someColorsByHand, (seen, look, byHand) => {
      const others = contrastFaults(seen, { ...look, ...byHand }).filter(
        ({ front, ground }) => !(front in byHand || ground in byHand),
      );
      assert.deepEqual(others, []);
    }),
    always,
  );
});

test("through a panel that is not solid the worst ground of a page counts", () => {
  const onBlack = { paint: "#000000", onPaint: "#ffffff" };
  const ofText = (look: Partial<Look>): string[] =>
    faultsOf({ ...onBlack, ...look }).filter((one) => one.startsWith("onPaint on paint:"));
  assert.deepEqual(ofText({ opacity: 100 }), []);
  assert.deepEqual(ofText({ opacity: 50 }), ["onPaint on paint: 3.9 of 4.5"]);
  assert.deepEqual(ofText({ opacity: 40, onPaint: "#808080" }), ["onPaint on paint: 1.0 of 4.5"]);
});

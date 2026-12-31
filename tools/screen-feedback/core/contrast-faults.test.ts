import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import { contrastFaults } from "./contrast-faults.ts";
import { always, lookWithoutColorsByHand, page, someColorsByHand } from "./fixtures/looks.ts";
import type { Look } from "./look-rules.ts";
import { readyMade } from "./ready-made.ts";
import { valuesAtStart } from "./settings.ts";

const gray = { style: { ground: "#808080" }, colorScheme: "dark" } as const;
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
    surface: "#ffffff",
    onSurface: "#ffffff",
    onSurfaceVariant: "#000000",
    surfaceContainer: "#ffffff",
    sliderTrack: "#ffffff",
    primary: "#000000",
    onPrimary: "#333333",
    badge: "#ffffff",
    onBadge: "#767676",
    success: "#000000",
    warning: "#000000",
    focusBorder: "#000000",
    input: "#ffffff",
    onInput: "#000000",
    button: "#ffffff",
  };
  assert.deepEqual(faultsOf(bad), [
    "onSurface on surface: 1.0 of 4.5",
    "onSurface on surfaceContainer: 1.0 of 4.5",
    "onSurface on sliderTrack: 1.0 of 4.5",
    "onPrimary on primary: 1.7 of 4.5",
    "badge on surface: 1.0 of 3",
  ]);
});

test("text at 4.5 is enough, and just below it is told", () => {
  const onWhite = (onSurface: string): string[] =>
    faultsOf({
      surface: "#ffffff",
      surfaceContainer: "#ffffff",
      sliderTrack: "#ffffff",
      onSurface,
    }).filter((one) => one.startsWith("onSurface on"));
  assert.deepEqual(
    [
      onWhite("#767676").includes("onSurface on sliderTrack: 4.5 of 4.5"),
      onWhite("#777777").length,
    ],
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
  const onBlack = { surface: "#000000", onSurface: "#ffffff" };
  const ofText = (look: Partial<Look>): string[] =>
    faultsOf({ ...onBlack, ...look }).filter((one) => one.startsWith("onSurface on surface:"));
  assert.deepEqual(ofText({ opacity: 100 }), []);
  assert.deepEqual(ofText({ opacity: 50 }), ["onSurface on surface: 3.9 of 4.5"]);
  assert.deepEqual(ofText({ opacity: 40, onSurface: "#808080" }), [
    "onSurface on surface: 1.0 of 4.5",
  ]);
});

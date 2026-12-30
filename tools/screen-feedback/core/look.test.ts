import assert from "node:assert/strict";
import test from "node:test";

import * as fc from "fast-check";

import { type Lines, lookOn } from "./look.ts";
import { contrast, schemeOf } from "./page-colors.ts";
import { allRules, type Values, valuesAtStart } from "./settings.ts";

type Pairs = Readonly<Record<string, readonly string[]>>;
const words: Pairs = {
  "on-paint": ["paint", "paint-lit", "paint-deep", "slot", "table-lit"],
  "on-paint-soft": ["paint", "paint-lit", "paint-deep", "slot"],
  "on-glass": ["glass", "glass-lit", "table", "table-lit"],
  "on-glass-soft": ["glass", "glass-lit", "table", "table-lit"],
  "on-cap": ["cap", "cap-lit", "cap-down"],
  "on-cap-soft": ["cap", "cap-lit", "sheet"],
  "on-sheet": ["sheet", "sheet-lit", "cap", "cap-lit", "cap-down"],
  "on-sheet-soft": ["sheet"],
  "on-go": ["go", "go-lit"],
  "on-mark": ["other", "best", "usable", "changed"],
  "on-count": ["count"],
  "on-ink": ["ink"],
  "sheet-alarm": ["sheet"],
  best: ["glass", "table", "paint"],
  usable: ["paint", "glass", "table", "table-lit"],
  changed: ["paint", "paint-lit", "glass", "slot"],
};
const shapes: Pairs = {
  "paint-edge": ["paint", "paint-deep", "slot", "table", "glass", "cap", "sheet"],
  focus: ["paint", "paint-deep", "slot", "table"],
  "sheet-focus": ["sheet"],
  count: ["paint", "paint-lit"],
  "lamp-on": ["cap-down"],
};
const readable = 4.5;
const visible = 3;

const colorIn = (lines: Lines, name: string): string =>
  lines[`--${name}`] ?? assert.fail(`There is no ${name}.`);
function unseen(lines: Lines, pairs: Pairs, least: number): string[] {
  return Object.entries(pairs).flatMap(([front, grounds]) =>
    grounds
      .filter((ground) => contrast(colorIn(lines, front), colorIn(lines, ground)) < least)
      .map((ground) => `${front} on ${ground}`),
  );
}
function seenBy(lines: Lines, names: readonly string[], ground: string): boolean {
  const colors = names.map((name) => colorIn(lines, name));
  return colors.some((color) => contrast(color, ground) >= visible);
}
function faultsOf(lines: Lines, grounds: readonly string[]): string[] {
  return [
    ...unseen(lines, words, readable),
    ...unseen(lines, shapes, visible),
    ...["paint", "paint-lit"]
      .filter((name) => !seenBy(lines, ["go", "go-line"], colorIn(lines, name)))
      .map((name) => `the main key on ${name}`),
    ...grounds
      .filter((ground) => !seenBy(lines, ["ink", "ink-edge"], ground))
      .map((ground) => `a mark on ${ground}`),
  ];
}

const color = fc
  .integer({ min: 0, max: 0xff_ff_ff })
  .map((n) => `#${n.toString(16).padStart(6, "0")}`);
const levers = fc.record(
  Object.fromEntries(
    allRules.map(([name, rule]) => {
      if ("oneOf" in rule) {
        return [name, fc.constantFrom(...rule.oneOf.map((one) => one.const))];
      }
      const { minimum, maximum, multipleOf: step } = rule;
      const places = fc.integer({ min: 0, max: (maximum - minimum) / step });
      return [name, places.map((place) => minimum + step * place)];
    }),
  ),
) as unknown as fc.Arbitrary<Values>;
const page = fc
  .record(
    {
      ground: color,
      text: color,
      accent: color,
      onAccent: color,
      corner: fc.nat(30),
      font: fc.constant("Verdana"),
    },
    { requiredKeys: ["ground"] },
  )
  .chain((style) =>
    fc.record({
      style: fc.constant(style),
      scheme: fc.constant(schemeOf(style.ground)),
      grounds: color.map((other) => [style.ground, other]),
    }),
  );
// Why: the same values in each run, so that a check that passed does not fail without a change.
const always = { seed: 7, numRuns: 1500 };

test("on any page and with any levers the tool and its marks can be seen", async () => {
  await fc.assert(
    fc.property(page, levers, (seen, wanted) => {
      assert.deepEqual(faultsOf(lookOn(seen, wanted), seen.grounds), []);
    }),
    always,
  );
});

test("over a picture a mark can be seen on every color", async () => {
  await fc.assert(
    fc.property(color, fc.constantFrom("light", "dark"), (ground, scheme) => {
      const lines = lookOn({ style: {}, scheme }, valuesAtStart);
      assert.deepEqual(faultsOf(lines, [ground]), []);
    }),
    always,
  );
});

test("without any wish the panel is gray, and only its main key has the color of the page", () => {
  const style = {
    ground: "#d81e2c",
    text: "#ffffff",
    accent: "#ffd400",
    onAccent: "#221100",
    font: "Verdana",
    corner: 0,
  };
  const lines = lookOn({ style, scheme: "dark", grounds: [style.ground] }, valuesAtStart);
  const channels = colorIn(lines, "paint")
    .match(/[0-9a-f]{2}/g)
    ?.map((one) => Number(`0x${one}`));
  assert.ok(Math.max(...(channels ?? [])) - Math.min(...(channels ?? [])) < 8, lines["--paint"]);
  assert.deepEqual([colorIn(lines, "go"), colorIn(lines, "on-go")], [style.accent, style.onAccent]);
  assert.deepEqual([lines["--words"], lines["--round"]], [undefined, undefined]);
});

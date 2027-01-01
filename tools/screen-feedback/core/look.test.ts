import assert from "node:assert/strict";
import test from "node:test";

import dark from "@melodic-software/design-system/colors.json" with { type: "json" };
import light from "@melodic-software/design-system/light-colors.json" with { type: "json" };
import * as fc from "fast-check";

import { type ContrastRule, shapes, texts } from "./color-pairs.ts";
import darkGreen from "./dark-green-colors.json" with { type: "json" };
import {
  always,
  color,
  linesOn,
  lookWithoutColorsByHand,
  page,
  someColorsByHand,
} from "./fixtures/looks.ts";
import ownLight from "./light-colors.json" with { type: "json" };
import { type Lines, lookOn } from "./look.ts";
import { lookRules } from "./look-rules.ts";
import { contrast } from "./page-colors.ts";
import { valuesAtStart } from "./settings.ts";
import { colorNames, isColorName, tokenOf } from "./theme-colors.ts";

const visible = 3;
const edges: ContrastRule = {
  ...shapes,
  groundsOf: { "paint-edge": ["paint", "paint-deep", "slot", "table", "glass", "cap", "sheet"] },
};

const colorIn = (lines: Lines, name: string): string =>
  lines[`--${name}`] ?? assert.fail(`There is no ${name}.`);
const unseen = (lines: Lines, { least, groundsOf }: ContrastRule): string[] =>
  Object.entries(groundsOf).flatMap(([front, grounds]) =>
    grounds
      .filter((ground) => contrast(colorIn(lines, front), colorIn(lines, ground)) < least)
      .map((ground) => `${front} on ${ground}`),
  );
function seenBy(lines: Lines, names: readonly string[], ground: string): boolean {
  const colors = names.map((name) => colorIn(lines, name));
  return colors.some((one) => contrast(one, ground) >= visible);
}
const unseenMarks = (lines: Lines, grounds: readonly string[]): string[] =>
  grounds
    .filter((ground) => !seenBy(lines, ["ink", "ink-edge"], ground))
    .map((ground) => `a mark on ${ground}`);
const unseenPrimaryButton = (lines: Lines): string[] =>
  ["paint", "paint-lit"]
    .filter((name) => !seenBy(lines, ["go", "go-line"], colorIn(lines, name)))
    .map((name) => `the primary button on ${name}`);

test("on any page and with any look without colors by hand the tool and its marks can be seen", async () => {
  await fc.assert(
    fc.property(page, lookWithoutColorsByHand, (seen, look) => {
      const lines = lookOn(seen, look);
      const isFromPage = ["neutral", "complementary"].includes(look.palette);
      const faults = [
        ...unseen(lines, texts),
        ...unseen(lines, shapes),
        ...unseenMarks(lines, seen.grounds),
        ...(isFromPage ? [...unseen(lines, edges), ...unseenPrimaryButton(lines)] : []),
      ];
      assert.deepEqual(faults, []);
    }),
    always,
  );
});

test("over a picture a mark can be seen on every color", async () => {
  await fc.assert(
    fc.property(color, fc.constantFrom("light", "dark"), (ground, colorScheme) => {
      const lines = lookOn({ style: {}, colorScheme }, valuesAtStart);
      assert.deepEqual(unseenMarks(lines, [ground]), []);
    }),
    always,
  );
});

test("a color by hand stands exactly as it was given, on any page and in any palette", async () => {
  await fc.assert(
    fc.property(page, lookWithoutColorsByHand, someColorsByHand, (seen, look, byHand) => {
      const lines = lookOn(seen, { ...look, ...byHand });
      const shown = Object.keys(byHand)
        .filter(isColorName)
        .map((name) => [name, colorIn(lines, tokenOf(name))]);
      assert.deepEqual(Object.fromEntries(shown), byHand);
    }),
    always,
  );
});

test("with a panel and a primary button by hand the primary button can still be seen", async () => {
  await fc.assert(
    fc.property(page, lookWithoutColorsByHand, color, color, (seen, look, surface, primary) => {
      assert.deepEqual(unseenPrimaryButton(lookOn(seen, { ...look, surface, primary })), []);
    }),
    always,
  );
});

const red = {
  ground: "#d81e2c",
  text: "#ffffff",
  accent: "#ffd400",
  onAccent: "#221100",
  font: "Verdana",
  corner: 0,
};
const onRed = { style: red, colorScheme: "dark", grounds: [red.ground] } as const;
const channelsOf = (hex: string): number[] =>
  (hex.match(/[0-9a-f]{2}/g) ?? []).map((one) => Number(`0x${one}`));

test("without any wish the panel is gray, and only its primary button has the color of the page", () => {
  const lines = lookOn(onRed, valuesAtStart);
  const channels = channelsOf(colorIn(lines, "paint"));
  assert.ok(Math.max(...channels) - Math.min(...channels) < 8, lines["--paint"]);
  assert.deepEqual([colorIn(lines, "go"), colorIn(lines, "on-go")], [red.accent, red.onAccent]);
  assert.deepEqual(
    [lines["--words"], lines["--round"], lines["--round-panel"]],
    ['"Screen Words", sans-serif', "5px", "8px"],
  );
});

test("on a page without colors the tool looks as every page of the design system", () => {
  for (const [colorScheme, set] of Object.entries({ dark, light })) {
    const lines = lookOn({ style: {}, colorScheme: colorScheme as "dark" }, valuesAtStart);
    const others = Object.entries(set).filter(
      ([name, value]) => !name.startsWith("ink") && colorIn(lines, name) !== value,
    );
    assert.deepEqual(others, []);
  }
});

test("the own palettes come as they are, and only what cannot be read is repaired", () => {
  for (const [colorScheme, set, repairs] of [
    ["dark", darkGreen, ["best", "lamp-on", "usable"]],
    ["light", ownLight, []],
  ] as const) {
    const lines = linesOn(onRed, { palette: "own", colorScheme });
    const others = Object.entries(set)
      .filter(([name]) => !name.includes("ink") && colorIn(lines, name) !== set[name as "best"])
      .map(([name]) => name);
    assert.deepEqual(others.toSorted(), repairs);
    assert.equal(lines["color-scheme"], `${colorScheme} !important`);
    assert.deepEqual(
      ["count", "on-count", "go-line"].map((name) => colorIn(lines, name)),
      [set.usable, set["on-mark"], "#0000"],
    );
  }
});

test("the own colors follow the page from light to dark", () => {
  const schemes = (["light", "dark"] as const).map(
    (colorScheme) => linesOn({ ...onRed, colorScheme }, { palette: "own" })["--paint"],
  );
  assert.deepEqual(schemes, [ownLight.paint, darkGreen.paint]);
});

test("each color of the form has a token of the design system", () => {
  const inForm = lookRules.filter(([, rule]) => "anyOf" in rule).map(([name]) => name);
  assert.deepEqual(new Set(colorNames), new Set(inForm));
});

test("complementary colors have one hue across from the page, and a gray page gets the neutral ones", () => {
  const blue = { style: { ground: "#1540a0", accent: "#2f6bff" }, colorScheme: "dark" } as const;
  const [red1 = 0, , blue1 = 0] = channelsOf(
    colorIn(linesOn(blue, { palette: "complementary" }), "paint"),
  );
  assert.ok(red1 > blue1, "blue has yellow and orange across");
  const gray = { style: { ground: "#777777", accent: "#222222" }, colorScheme: "dark" } as const;
  assert.deepEqual(linesOn(gray, { palette: "complementary" }), linesOn(gray, {}));
});

test("with a panel by hand the tool is as light or dark as that panel", () => {
  const schemes = ["#ffffff", "#000000"].map(
    (surface) => linesOn(onRed, { palette: "own", surface })["color-scheme"],
  );
  assert.deepEqual(schemes, ["light !important", "dark !important"]);
});

test("each value of the form arrives in its line", () => {
  const lines = linesOn(onRed, {
    textSize: 120,
    font: "serif",
    spacing: 150,
    buttonHeight: 130,
    targetSize: 44,
    radius: 0,
    panelRadius: 28,
    border: 2.5,
    shadow: 0,
    buttonDepth: 0,
    opacity: 60,
  });
  assert.deepEqual(
    ["larger", "words", "letters-apart", "space", "tall", "target", "lift", "solid"].map((name) =>
      colorIn(lines, name),
    ),
    [
      "1.2",
      'Georgia, "Times New Roman", serif',
      "0",
      "calc(1.125 * var(--u))",
      "1.3",
      "44px",
      "calc(0 * var(--u))",
      "60%",
    ],
  );
  assert.deepEqual([lines["--round"], lines["--round-panel"]], ["0px", "28px"]);
  assert.match(colorIn(lines, "afloat"), /, 0 0 0 2\.5px var\(--paint-edge\), .*\/ 0\)$/);
});

test("font and radius of the page are worn when it has some, and else those of the tool", () => {
  const wish = { font: "page", radiusFrom: "page" } as const;
  const worn = (seen: Parameters<typeof lookOn>[0]) => {
    const lines = linesOn(seen, wish);
    return [lines["--words"], lines["--round"]];
  };
  assert.deepEqual(worn({ ...onRed, style: { ...red, corner: 6 } }), [
    'Verdana, "Screen Words", sans-serif',
    "min(6px, 0.7em)",
  ]);
  assert.deepEqual(worn({ style: {}, colorScheme: "dark" }), ['"Screen Words", sans-serif', "5px"]);
});

import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";

import { rgb, wcagContrast } from "culori";

import { lookText } from "../../node/css-bundle.ts";
import dark from "./colors.json" with { type: "json" };
import light from "./light-colors.json" with { type: "json" };

type Color = keyof typeof dark;
type Pairs = Readonly<Partial<Record<Color, readonly Color[]>>>;

const readable = 4.5;
const visible = 3;

const words: Pairs = {
  "on-paint": ["paint", "paint-lit", "paint-deep", "slot", "table-lit"],
  "on-paint-soft": ["paint", "paint-lit", "paint-deep", "slot"],
  "on-glass": ["glass", "glass-lit", "table", "table-lit", "slot"],
  "on-glass-soft": ["glass", "glass-lit", "table", "table-lit"],
  "on-cap": ["cap", "cap-lit", "cap-down"],
  "on-cap-soft": ["cap", "cap-lit", "sheet"],
  "on-cap-off": ["paint"],
  "on-go": ["go", "go-lit"],
  "on-sheet": ["sheet", "sheet-lit"],
  "on-sheet-soft": ["sheet"],
  "sheet-alarm": ["sheet"],
  "on-alarm": ["alarm", "paint"],
  "on-mark": ["other", "best", "usable", "changed", "ink", "alarm-edge"],
  best: ["glass", "table"],
  usable: ["paint", "glass", "table", "table-lit"],
  no: ["glass", "table"],
  changed: ["paint", "paint-lit", "glass", "slot"],
};
const shapes: Pairs = {
  focus: ["paint", "paint-deep", "slot", "table"],
  "sheet-focus": ["sheet", "sheet-lit", "cap"],
  "sheet-alarm": ["sheet", "sheet-lit"],
  "on-paint": ["paint", "glass", "slot"],
  "paint-edge": ["paint", "paint-deep", "slot", "table", "glass", "cap", "sheet"],
  "sheet-edge": ["sheet"],
  "alarm-edge": ["paint", "glass", "glass-lit"],
  changed: ["slot"],
  best: ["paint"],
  other: ["paint", "glass"],
  "lamp-on": ["cap-down"],
};
const sets = { dark, light };

const tooPale = (pairs: Pairs, least: number): string[] =>
  Object.entries(sets).flatMap(([scheme, set]) =>
    Object.entries(pairs).flatMap(([front, backs]) =>
      backs
        .map((back) => ({ back, contrast: wcagContrast(set[front as Color], set[back]) }))
        .filter(({ contrast }) => contrast < least)
        .map(({ back, contrast }) => `${scheme}: ${front} on ${back}: ${contrast.toFixed(2)}`),
    ),
  );

test("Words were too pale to read on what was behind them.", () => {
  assert.deepEqual(tooPale(words, readable), []);
});

test("The edge of a control was too pale to see.", () => {
  assert.deepEqual(tooPale(shapes, visible), []);
});

test("only a sign or a mark has a color, so everything else fits to every page", () => {
  const mostBetweenChannels = 4.5 / 255;
  const spreadOf = (color: string): number => {
    const { r = 0, g = 0, b = 0 } = rgb(color) ?? {};
    return Math.max(r, g, b) - Math.min(r, g, b);
  };
  const signs = /alarm|best|usable|changed|other|on-mark|lamp-on|^ink(?!-pale)|needle/;
  const colored = Object.entries(sets).flatMap(([scheme, set]) =>
    Object.entries(set)
      .filter(([name, color]) => !signs.test(name) && spreadOf(color) > mostBetweenChannels)
      .map(([name, color]) => `${scheme}: ${name} ${color}`),
  );
  assert.deepEqual(colored, []);
});

test("where every ground is light, one red means wrong", () => {
  assert.equal(light["alarm-edge"], light["sheet-alarm"]);
});

const module = dirname(import.meta.dirname);
const files = globSync("**/*.{css,ts}", { cwd: module, exclude: ["examples/**", "**/*.test.ts"] });
const read = (path: string): string => readFileSync(join(module, path), "utf8");

test("A color was written outside the look, and a new look missed it.", () => {
  const color = /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|: (?:white|black)\b/i;
  const found = files.flatMap((path) =>
    read(path)
      .split("\n")
      .filter((line) => color.test(line) && !/^\s*(?:\/\*|\/\/|\*)/.test(line))
      .map((line) => `${path}: ${line.trim()}`),
  );
  assert.ok(files.length > 20);
  assert.deepEqual(found, []);
});

test("a page in a single file gets the whole look with it", () => {
  const text = lookText({ hasFigures: true });
  assert.match(text, /:root \{ --paint: #/);
  assert.match(text, /\(prefers-color-scheme: light\) \{ :root \{ --paint: #/);
  assert.match(text, /:root,\s+\.wears-theme \{\s+--words: "Screen Words"/);
  assert.match(text, /\.button \{/);
  assert.equal(text.match(/base64,/g)?.length, 3);
  assert.doesNotMatch(text, /url\((?!"data:)/, "nothing is loaded from elsewhere");
  assert.doesNotMatch(lookText({ hasFigures: false }), /font-family: "Screen Figures"/);
});

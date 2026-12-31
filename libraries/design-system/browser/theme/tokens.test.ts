import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";

import { wcagContrast } from "culori";

import { lookText } from "../../node/css-bundle.ts";
import colors from "./colors.json" with { type: "json" };
import light from "./light-colors.json" with { type: "json" };

type Color = keyof typeof colors;
type Pairs = Readonly<Partial<Record<Color, readonly Color[]>>>;

const readable = 4.5;
const visible = 3;

const words: Pairs = {
  "on-paint": ["paint", "paint-lit", "paint-deep", "slot"],
  "on-paint-soft": ["paint", "paint-lit", "paint-deep", "slot"],
  "on-glass": ["glass", "glass-lit", "table", "table-lit"],
  "on-glass-soft": ["glass", "glass-lit", "table", "table-lit"],
  "on-cap": ["cap", "cap-lit", "cap-down", "best", "usable"],
  "on-cap-soft": ["cap", "cap-lit", "sheet"],
  "on-go": ["go", "go-lit"],
  "on-sheet": ["sheet", "sheet-lit"],
  "on-sheet-soft": ["sheet"],
  "sheet-alarm": ["sheet"],
  "on-alarm": ["alarm", "paint"],
  "on-mark": ["other"],
  best: ["glass", "table"],
  usable: ["glass", "table"],
  no: ["glass", "table"],
  changed: ["paint", "paint-lit", "glass", "slot"],
};
const shapes: Pairs = {
  focus: ["paint", "paint-deep", "slot", "table"],
  "sheet-focus": ["sheet"],
  cap: ["paint", "slot"],
  "alarm-edge": ["paint", "glass"],
  changed: ["slot"],
};

const lightWords: Pairs = {
  ...words,
  "on-paint": ["paint", "paint-lit", "paint-deep", "slot", "table-lit"],
  "on-cap": ["cap", "cap-lit", "cap-down"],
  "on-mark": ["other", "best", "usable", "changed", "ink"],
  usable: ["paint", "glass", "table", "table-lit"],
};
const lightShapes: Pairs = {
  ...shapes,
  cap: [],
  "paint-edge": ["paint", "paint-deep", "slot", "table", "table-lit", "glass", "cap", "sheet"],
  best: ["paint"],
  other: ["paint", "glass"],
  "sheet-edge": ["sheet"],
  "lamp-on": ["cap-down"],
};

const tooPale = (pairs: Pairs, least: number, set = colors): string[] =>
  Object.entries(pairs).flatMap(([front, backs]) =>
    backs
      .map((back) => ({ back, contrast: wcagContrast(set[front as Color], set[back]) }))
      .filter(({ contrast }) => contrast < least)
      .map(({ back, contrast }) => `${front} on ${back}: ${contrast.toFixed(2)}`),
  );

test("Words were too pale to read on what was behind them.", () => {
  assert.deepEqual(tooPale(words, readable), []);
  assert.deepEqual(tooPale(shapes, visible), []);
});

test("words and the edges of controls are seen in the light set too", () => {
  assert.deepEqual(tooPale(lightWords, readable, light), []);
  assert.deepEqual(tooPale(lightShapes, visible, light), []);
});

const part = dirname(import.meta.dirname);
const files = globSync("**/*.{css,ts}", { cwd: part, exclude: ["examples/**", "**/*.test.ts"] });
const read = (path: string): string => readFileSync(join(part, path), "utf8");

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

test("a name of the look that a part uses is there", () => {
  const text = files.map(read).join("\n");
  const given = new Set([...text.matchAll(/--([a-z-]+)(?::|",)/g)].map(([, name]) => name));
  const used = [...text.matchAll(/var\(--([a-z-]+)/g)].map(([, name = ""]) => name);
  assert.ok(used.length > 200);
  assert.deepEqual(
    used.filter((name) => !given.has(name) && !Object.hasOwn(colors, name)),
    [],
  );
});

test("a page in a single file gets the whole look with it", () => {
  const text = lookText({ hasFigures: true });
  assert.match(text, /:root \{ --paint: #/);
  assert.match(text, /:root,\s+\.wears-theme \{\s+--words: "Screen Words"/);
  assert.match(text, /\.cap \{/);
  assert.equal(text.match(/base64,/g)?.length, 3);
  assert.doesNotMatch(text, /url\((?!"data:)/, "nothing is loaded from elsewhere");
  assert.doesNotMatch(lookText({ hasFigures: false }), /font-family: "Screen Figures"/);
});

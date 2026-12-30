import assert from "node:assert/strict";
import test from "node:test";

import dark from "@melodic-software/design-system/colors.json" with { type: "json" };
import light from "@melodic-software/design-system/light-colors.json" with { type: "json" };

import { type Colors, colorsFrom, contrast, schemeOf } from "./page-colors.ts";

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
  "sheet-alarm": ["sheet"],
  best: ["glass", "table", "paint"],
  usable: ["paint", "glass", "table", "table-lit"],
  changed: ["paint", "paint-lit", "glass", "slot"],
};
const shapes: Pairs = {
  "paint-edge": ["paint", "paint-deep", "slot", "table", "glass", "cap", "sheet", "page"],
  focus: ["paint", "paint-deep", "slot", "table"],
  "sheet-focus": ["sheet"],
  go: ["paint", "page"],
  "lamp-on": ["cap-down"],
};
const readable = 4.5;
const visible = 3;

function unseen(colors: Colors, pairs: Pairs, least: number): string[] {
  const colorOf = (name: string): string => colors[name] ?? assert.fail(`There is no ${name}.`);
  return Object.entries(pairs).flatMap(([front, grounds]) =>
    grounds
      .filter((ground) => contrast(colorOf(front), colorOf(ground)) < least)
      .map((ground) => `${front} on ${ground}`),
  );
}

// Why: the same colors in each run, so that a failure can be looked at again.
function* colorsFromSeed(seed: number): Generator<string, never> {
  const [factor, prime, colorCount] = [16_807, 2_147_483_647, 0x1_00_00_00];
  for (let now = seed; ; ) {
    now = (now * factor) % prime;
    yield `#${(now % colorCount).toString(16).padStart(6, "0")}`;
  }
}

test("whatever colors a page has, the tool can be read on it", () => {
  const random = colorsFromSeed(7);
  const next = (): string => random.next().value;
  for (let round = 0; round < 1500; round += 1) {
    const page = { ground: next(), text: next(), accent: next(), onAccent: next() };
    const own = schemeOf(page.ground) === "dark" ? dark : light;
    const colors = { ...colorsFrom(page, own), page: page.ground };
    assert.deepEqual(
      [...unseen(colors, words, readable), ...unseen(colors, shapes, visible)],
      [],
      JSON.stringify(page),
    );
  }
});

test("colors that can be read already stay as the page has them", () => {
  const page = { ground: "#f6f8fb", text: "#17202e", accent: "#2563eb", onAccent: "#ffffff" };
  const colors = colorsFrom(page, light);
  assert.deepEqual(
    [colors["on-paint"], colors.go, colors["on-go"]],
    [page.text, page.accent, page.onAccent],
  );
});

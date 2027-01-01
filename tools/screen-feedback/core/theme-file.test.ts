import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import * as fc from "fast-check";

import example from "../schemas/examples/feedback-theme.example.json" with { type: "json" };
import { always, anyTheme } from "./fixtures/looks.ts";
import { readyMade } from "./ready-made.ts";
import { freeName, readTheme, textOfTheme } from "./theme-file.ts";

const place = "themes/neon.json";
const head = { format: "feedback-theme", version: 1 };
const mistakesOf = (file: unknown): readonly string[] =>
  readTheme(JSON.stringify(file), place).mistakes ?? [];

test("every ready-made theme is on the shelf, and its file has no mistake", () => {
  const folder = join(import.meta.dirname, "../themes");
  const files = readdirSync(folder).map((name) =>
    readTheme(readFileSync(join(folder, name), "utf8"), name),
  );
  assert.deepEqual(
    files.flatMap(({ mistakes = [] }) => mistakes),
    [],
  );
  const byName = (one: { name: string }, other: { name: string }): number =>
    one.name.localeCompare(other.name);
  const [first, ...others] = readyMade;
  assert.deepEqual(first, { name: "Neutral", values: {} });
  assert.deepEqual(
    files.flatMap(({ theme }) => theme ?? []).toSorted(byName),
    others.toSorted(byName),
  );
  const { name, values } = example;
  assert.deepEqual(readTheme(JSON.stringify(example), place).theme, { name, values });
});

test("a mistake names the place, the value and what is allowed", () => {
  const right = { ...head, name: "Neon", values: {} };
  const nameRule = "1 to 40 characters, no space at either end, no control character.";
  for (const [file, says] of [
    [
      { ...right, values: { corners: 99 } },
      '"corners" cannot be 99. It can be: 0 to 20 in steps of 1.',
    ],
    [
      { ...right, values: { border: 0.7 } },
      '"border" cannot be 0.7. It can be: 0 to 5 in steps of 0.5.',
    ],
    [
      { ...right, values: { surface: "#FF0000" } },
      '"surface" cannot be "#FF0000". It can be: auto, or a color in small letters such as #1a2b3c.',
    ],
    [
      { ...right, values: { palette: "blue" } },
      '"palette" cannot be "blue". It can be: neutral, complementary, own.',
    ],
    [{ ...head, values: {} }, '"name" is missing.'],
    [{ ...head, name: "Neon" }, '"values" is missing.'],
    [{ ...right, values: [] }, '"values" cannot be []. It can be: an object in JSON.'],
    [{ ...right, name: " Neon" }, `"name" cannot be " Neon". It can be: ${nameRule}`],
    [{ ...right, name: "Ne\ton" }, `"name" cannot be "Ne\\ton". It can be: ${nameRule}`],
    [{ ...right, name: "" }, `"name" cannot be "". It can be: ${nameRule}`],
    [
      { ...right, author: "me" },
      'There is no "author" in a theme. There are: $schema, format, version, name, values.',
    ],
    [[], "A theme is an object in JSON."],
  ] as const) {
    assert.deepEqual(mistakesOf(file), [`${place}: ${says}`]);
  }
  for (const name of ["textsize", "enter", "theme", "__proto__"]) {
    const [says = ""] = mistakesOf({ ...head, name: "Neon", values: JSON.parse(`{"${name}": 1}`) });
    assert.ok(says.startsWith(`${place}: There is no value "${name}" in a theme.`), says);
  }
});

test("a name is counted in characters as people see them", () => {
  const most = "🎨".repeat(40);
  assert.deepEqual(mistakesOf({ ...head, name: most, values: {} }), []);
  assert.equal(mistakesOf({ ...head, name: `${most}🎨`, values: {} }).length, 1);
});

test("a broken file is refused whole, and each of its mistakes is told", () => {
  const file = { ...head, name: "Neon", values: { corners: 99, textSize: 120, font: "Comic" } };
  const { theme, mistakes = [] } = readTheme(JSON.stringify(file), place);
  assert.deepEqual([theme, mistakes.length], [undefined, 2]);
});

test("a theme of another version is refused, and nothing else in it is judged", () => {
  const later = { ...head, version: 2, name: "Neon", glow: {} };
  assert.deepEqual(mistakesOf(later), [`${place}: "version" cannot be 2. This tool reads 1.`]);
  const { version: _none, ...without } = { ...head, name: "Neon", values: {} };
  assert.deepEqual(mistakesOf(without), [`${place}: "version" is missing. This tool reads 1.`]);
  assert.deepEqual(mistakesOf({ ...later, format: "values" }), [
    `${place}: "format" cannot be "values". This tool reads "feedback-theme".`,
  ]);
});

test("a file that is not JSON is told in the words of the parser", () => {
  const { theme, mistakes } = readTheme('{ "name": "Neon", ', place);
  assert.equal(theme, undefined);
  assert.match(mistakes?.join() ?? "", /^themes\/neon\.json: .*JSON at position 18/);
});

test("what was written is read as the same theme", async () => {
  await fc.assert(
    fc.property(anyTheme, (values) => {
      const theme = { name: "Neon", values };
      assert.deepEqual(readTheme(textOfTheme(theme), place), { theme });
    }),
    always,
  );
});

test("a name that is taken gets a number, and never more than 40 characters", () => {
  const long = `${"a".repeat(37)} bc`;
  const shelf = ["Neon", "neon 2", long].map((name) => ({ name }));
  assert.equal(freeName("Light", shelf), "Light");
  assert.equal(freeName("NEON", shelf), "NEON 3");
  assert.equal(freeName(long, shelf), `${"a".repeat(37)} 2`);
  assert.equal(freeName(`${"b".repeat(40)} changed`, shelf), "b".repeat(40));
});

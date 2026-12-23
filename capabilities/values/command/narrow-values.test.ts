import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import type { Things } from "./generated/things.ts";
import type { Values } from "./generated/values.ts";
import { run } from "./narrow-values.ts";

const example = (name: string) =>
  JSON.parse(
    readFileSync(join(import.meta.dirname, "../contract/", `${name}.example.json`), "utf8"),
  );
const values: Values = example("values");
const colors: Values = example("values.color");
const things: Things = example("things");

test("keeps the values of one thing, the strongest first", () => {
  const { billow, windSpeed } = values.values;
  const narrowed = run({ values, things, thing: "moth" });
  assert.deepEqual(Object.entries(narrowed.values), [
    ["billow", billow],
    ["windSpeed", windSpeed],
  ]);
  assert.equal(narrowed.subject, values.subject);
});

test("keeps nothing for a thing that no value shapes", () => {
  assert.deepEqual(run({ values, things, thing: "sun" }).values, {});
});

test("keeps a color as it is now, and the one it started with", () => {
  const painted: Things = { ...things, things: { moth: { name: "Moth kite", values: ["sail"] } } };
  assert.deepEqual(run({ values: colors, things: painted, thing: "moth" }), colors);
});

test("a thing that does not exist is refused with the names of those that do", () => {
  assert.throws(() => run({ values, things, thing: "mouth" }), /mouth.*Known: moth, sun/);
});

test("a thing that names a value that does not exist is refused", () => {
  assert.throws(() => run({ values: colors, things, thing: "moth" }), /moth is shaped by billow/);
});

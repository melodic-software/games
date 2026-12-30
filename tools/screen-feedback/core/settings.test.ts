import assert from "node:assert/strict";
import test from "node:test";

import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import { memoryStorage } from "./memory-storage.ts";
import { NotSet } from "./open-settings.ts";
import { mistakeIn, mistakesIn, resolve } from "./settings.ts";

test("a value that cannot be is passed over and named, and what lies below it holds", () => {
  const given = {
    repository: { textSize: 120 },
    person: { textSize: 125, theme: "blue", color: "red" },
  };
  const { now, from } = resolve(given);
  assert.deepEqual([now.textSize, from.textSize, from.theme], [120, "repository", "default"]);
  const mistakes = mistakesIn(given);
  assert.equal(mistakes.length, 3);
  assert.match(mistakes[0] ?? "", /person: "textSize" cannot be 125.*80 to 160 in steps of 10/);
});

test("a number can be its smallest and its largest value, and none beyond them", () => {
  const isAllowed = (value: number): boolean => mistakeIn("textSize", value) === undefined;
  assert.deepEqual([70, 80, 160, 170].map(isAllowed), [false, true, true, false]);
});

test("without the value of the person, that of the repository holds", () => {
  const { without } = resolve({ repository: { textSize: 120 }, person: { textSize: 80 } });
  assert.equal(without.textSize, 120);
});

test("every window shows what the person sets, and after putting back what the repository says", async () => {
  const { openTab, person, settings } = await openWithOneTab(memoryStorage());
  const windows = [windowIn(person), windowIn(openTab())];
  const sizes = (): number[] => windows.map((shown) => shown().settings.now.textSize);
  settings.set("repository", "textSize", 120);
  await person.set("textSize", 80);
  assert.deepEqual(sizes(), [80, 80]);
  await assert.rejects(person.set("textSize", 81), NotSet);
  assert.deepEqual(sizes(), [80, 80]);
  await person.set("textSize", undefined);
  assert.deepEqual(sizes(), [120, 120]);
});

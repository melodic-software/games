import assert from "node:assert/strict";
import test from "node:test";

import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import { memoryStorage } from "./memory-storage.ts";
import { NotSet } from "./open-settings.ts";
import { mistakesIn, resolve } from "./settings.ts";

test("a value that cannot be is passed over and named, and what lies below it holds", () => {
  const given = {
    repository: { textSize: 120 },
    person: { textSize: 125, colorScheme: "blue", color: "red" },
  };
  const { now, from } = resolve(given);
  assert.deepEqual([now.textSize, from.textSize, from.colorScheme], [120, "repository", "default"]);
  const mistakes = mistakesIn(given);
  assert.equal(mistakes.length, 3);
  assert.match(mistakes[0] ?? "", /person: "textSize" cannot be 125.*80 to 160 in steps of 10/);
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

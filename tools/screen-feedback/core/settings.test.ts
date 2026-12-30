import assert from "node:assert/strict";
import test from "node:test";

import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import { memoryStorage } from "./memory-storage.ts";
import { NotSet } from "./open-settings.ts";
import { mistakesIn, resolve } from "./settings.ts";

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

test("what the person puts back is again what repository and page say", async () => {
  const { person, settings } = await openWithOneTab(memoryStorage());
  const shown = windowIn(person);
  const sizeNow = (): number => shown().settings.now.textSize;
  settings.set("repository", "textSize", 120);
  person.passSettings({ textSize: 130 });
  assert.equal(sizeNow(), 130);
  await person.set("textSize", 80);
  assert.deepEqual([sizeNow(), shown().settings.without.textSize], [80, 130]);
  await person.set("textSize", undefined);
  assert.equal(sizeNow(), 130);
  await assert.rejects(person.set("textSize", 81), NotSet);
  assert.equal(sizeNow(), 130);
});

test("what a person presses has an effect, also after an agent tried something out", async () => {
  const { person, settings } = await openWithOneTab(memoryStorage());
  const shown = windowIn(person);
  settings.set("session", "theme", "own");
  await person.set("theme", "page");
  assert.equal(shown().settings.now.theme, "page");
});

test("what one page asks for does not reach the page in the next tab", async () => {
  const { openTab, person } = await openWithOneTab(memoryStorage());
  const other = windowIn(openTab());
  person.passSettings({ textSize: 150 });
  assert.equal(other().settings.now.textSize, 100);
});

import assert from "node:assert/strict";
import test from "node:test";

import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import { memoryStorage } from "./memory-storage.ts";
import { NotSet } from "./open-settings.ts";
import { mistakeIn, mistakesIn, readWritten, resolve, withValue } from "./settings.ts";

test("a value that cannot be is passed over and named, and what lies below it holds", () => {
  const given = {
    repository: { textSize: 120 },
    user: { textSize: 125, theme: "blue", color: "red" },
  };
  const { now, from } = resolve(given);
  assert.deepEqual([now.textSize, from.textSize, from.theme], [120, "repository", "default"]);
  const mistakes = mistakesIn(given);
  assert.equal(mistakes.length, 3);
  assert.match(mistakes[0] ?? "", /user: "textSize" cannot be 125.*80 to 160 in steps of 10/);
});

test("the kinds of comments of the person win over those of the repository, as a whole", () => {
  const repository = { commentKinds: { fix: "Fix", idea: "Idea" } };
  const user = { commentKinds: { good: "Good", bad: "Bad" } };
  assert.deepEqual(resolve({ repository, user }).commentKinds, user.commentKinds);
  const faulty = { commentKinds: { Fix: "Fix", idea: "" } };
  assert.deepEqual(resolve({ repository, user: faulty }).commentKinds, repository.commentKinds);
  assert.equal(mistakesIn({ user: faulty }).length, 1);
  assert.equal("commentKinds" in resolve({}), false);
});

test("a number can be its smallest and its largest value, and none beyond them", () => {
  const isAllowed = (value: number): boolean => mistakeIn("textSize", value) === undefined;
  assert.deepEqual([70, 80, 160, 170].map(isAllowed), [false, true, true, false]);
});

test("without the value of the person, that of the repository holds", () => {
  const { without } = resolve({ repository: { textSize: 120 }, user: { textSize: 80 } });
  assert.equal(without.textSize, 120);
});

test("where a window stands is merged field by field, and a field that cannot be is passed over", () => {
  const given = {
    repository: {
      windows: { panel: { place: "left", sideWidth: 30 }, files: { place: "top-left" } },
    },
    user: { windows: { panel: { place: "loose", x: 20.5, y: -1 }, comments: "left" } },
  };
  assert.deepEqual(resolve(given).windows, {
    panel: { place: "loose", x: 20.5, sideWidth: 30 },
    files: { place: "top-left" },
    comments: {},
  });
  const [ofPanel = "", ofComments = "", ...others] = mistakesIn(given);
  assert.match(ofPanel, /user: "windows\.panel\.y" cannot be -1.*0 to 100000/);
  assert.match(ofComments, /"windows\.comments" is an object with any of: place, /);
  assert.deepEqual(others, []);
  assert.match(mistakeIn("windows.panel", { color: "red" }) ?? "", /has no "color"/);
});

test("setting a part of a window keeps the rest of it, and all other windows", () => {
  const before = withValue({ font: "page" }, "windows.panel", { place: "left", isFolded: true });
  const both = withValue(before, "windows.files", { place: "top-left" });
  const next = withValue(both, "windows.panel", { place: "right" });
  assert.deepEqual(next, {
    font: "page",
    windows: { panel: { place: "right", isFolded: true }, files: { place: "top-left" } },
  });
  assert.deepEqual(withValue(next, "windows.panel", undefined), {
    font: "page",
    windows: { files: { place: "top-left" } },
  });
});

test("what is written in a command is read as the value that the rule wants", () => {
  assert.deepEqual(readWritten("windows.panel.isFolded", "true").value, { isFolded: true });
  assert.deepEqual(readWritten("windows.panel.x", "20.5").value, { x: 20.5 });
  assert.deepEqual(readWritten("windows.panel.place", "7"), {
    name: "windows.panel",
    value: { place: "7" },
  });
  assert.deepEqual(readWritten("textSize", "120"), { name: "textSize", value: 120 });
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

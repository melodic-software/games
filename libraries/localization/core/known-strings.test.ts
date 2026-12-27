import assert from "node:assert/strict";
import test from "node:test";

import { withoutForeignWords, wordIdOf } from "./known-strings.ts";
import { wordsFrom } from "./localizer.ts";

test("words on the screen lead back to their id, also when something is filled in", () => {
  const en = { "gate.open": "Open the gate (now)", "gate.of": "Gate of {$name}" };
  const word = wordsFrom({ en });
  assert.equal(wordIdOf(` ${word("gate.open")} `), "gate.open");
  assert.equal(wordIdOf(word("gate.of", { name: "Finch" })), "gate.of");
  for (const text of ["", " ", "Something else", "Gate of ".padEnd(500, "x")]) {
    assert.equal(wordIdOf(text), undefined, text);
  }
});

test("A text with hardly a letter of its own was found in every line.", () => {
  wordsFrom({ en: { any: "{$one}: {$other}" } });
  assert.equal(wordIdOf("Finch: hello"), undefined);
});

test("of two files with the same words, the one that is meant is found", () => {
  wordsFrom({ en: { "lid.open": "Lift it" } }, { folder: "house/lid/words" });
  wordsFrom({ en: { "door.open": "Lift it" } }, { folder: "house/door/words" });
  assert.equal(wordIdOf("Lift it"), "lid.open");
  assert.equal(wordIdOf("Lift it", ["door"]), "door.open");
});

test("What somebody wrote could be read in a report.", () => {
  wordsFrom({ en: { "own.go": "Go on", "own.by": "Waiting for {$name} since {$count}" } });
  const shown = {
    " Go on ": "Go on",
    "Waiting for Ann Finch since 12": "Waiting for ▒▒▒ ▒▒▒▒▒ since 12",
    Ann: "▒▒▒",
    "3 : 12": "3 : 12",
    "0739": "▒▒▒▒",
    "Waiting for 0739 since 1": "Waiting for ▒▒▒▒ since 1",
    "https://made-up.example/#abc": "▒".repeat(28),
    ["a".repeat(300)]: "▒".repeat(300),
    "": "",
  };
  for (const [text, expected] of Object.entries(shown)) {
    assert.equal(withoutForeignWords(text), expected);
  }
});

import assert from "node:assert/strict";
import test from "node:test";

import { languageNow, wordsFrom } from "./localizer.ts";
import { piecesOf } from "./message-format.ts";

const en = {
  hint: "Press a part",
  greeting: "Hello, {$name}. {$count} left",
  signs: "← →",
  marks: "\\{ \\} \\\\",
};

test("a text is found by its id, and what is given is filled in", () => {
  const word = wordsFrom({ en });
  assert.equal(word("hint"), "Press a part");
  assert.equal(word("greeting", { name: "World", count: 2 }), "Hello, World. 2 left");
  assert.equal(word("marks"), "{ } \\");
});

test("a language falls back to the broader one, and then to English", () => {
  const files = { en, de: { hint: "Teil drücken", signs: "x" }, "de-AT": { signs: "y" } };
  const word = wordsFrom(files, { language: "de-AT" });
  assert.deepEqual([word("signs"), word("hint")], ["y", "Teil drücken"]);
  assert.equal(word("greeting", { name: "A", count: 1 }), "Hello, A. 1 left");
});

test("the address of the page says which language is wanted", () => {
  assert.equal(languageNow(), "en", "where there is no page");
  Object.assign(globalThis, { location: { search: "?language=de&count=2" } });
  assert.equal(languageNow(), "de");
  assert.equal(wordsFrom({ en, de: { hint: "Teil drücken" } })("hint"), "Teil drücken");
  Reflect.deleteProperty(globalThis, "location");
});

test("a text that is nowhere is shown as its id, so that somebody sees it", () => {
  assert.equal(wordsFrom<string>({ en })("lost.id"), "‹lost.id›");
});

test("what this small reader does not know is told with its file, and only that text suffers", () => {
  const told: string[] = [];
  Object.assign(globalThis, { reportError: ({ message }: Error) => told.push(message) });
  for (const text of [".match {$count}", "{{x}}", "{$count :number}", "a { b", "a } b", "\\n"]) {
    assert.throws(() => piecesOf(text), /Only \{\$name\}/, text);
    const files = { en: { text, hint: en.hint } };
    const word = wordsFrom(files, { language: "de", folder: "office/stapler/words" });
    assert.deepEqual(
      [word("text"), word("text"), word("hint")],
      [`‹${text}›`, `‹${text}›`, en.hint],
    );
    assert.equal(told.length, 1, "once, however often it is asked for");
    assert.match(told.pop() ?? "", /^office\/stapler\/words\/en\.json, "text": Only/);
  }
  Reflect.deleteProperty(globalThis, "reportError");
});

test("A command that wrote a broken text said nothing about it.", (t) => {
  const told = t.mock.method(process, "emitWarning", () => undefined);
  const files = { en: { text: "{{x}}" } };
  assert.equal(wordsFrom(files, { folder: "stapler/words" })("text"), "‹{{x}}›");
  assert.match(String(told.mock.calls[0]?.arguments[0]), /stapler\/words\/en\.json, "text": Only/);
});

test("the test language is longer, has accents and brackets, and keeps what is filled in", () => {
  const word = wordsFrom({ en }, { language: "en-XA" });
  assert.match(word("hint"), /^\[Préss å pårt .+\]$/);
  assert.ok(word("hint").length >= en.hint.length * 1.8);
  assert.match(word("greeting", { name: "World", count: 2 }), /Héllö, World\. 2 léft/);
  assert.equal(word("signs"), "← →");
});

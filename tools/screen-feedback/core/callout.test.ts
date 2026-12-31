import assert from "node:assert/strict";
import test from "node:test";

import { letterOf, type NewCallout, newCallout, readCallout, sourcesIn } from "./callout.ts";
import { at, page, savePath } from "./fixtures/conversation.ts";

const link = (address: string) => ({ name: address, address });
const evidence = (label: string, words: string, ...addresses: readonly string[]) => ({
  label,
  words,
  links: addresses.map(link),
});

test("several pages of one site are one source", () => {
  const [one, other] = ["https://one.example/a", "https://two.example"];
  assert.equal(sourcesIn([one, other, "https://one.example/b"].map(link)), 2);
  assert.equal(sourcesIn([]), 0);
});

test("a callout says the same after it was stored, each part under its label", () => {
  const given: NewCallout = {
    selectors: [
      { type: "CssSelector", value: "#save" },
      { type: "TextQuoteSelector", exact: "Save" },
    ],
    words: "Too small.\nA finger needs more.",
    recommendation: {
      verdict: "Make it 44 px high.\nLeave its width.",
      evidence: [
        evidence("Measurement", "24 px high.\n90 px wide."),
        evidence("Sources", "", "https://one.example", "https://two.example"),
      ],
    },
  };
  const callout = newCallout(given, page, at(1));
  const { words, verdict, evidence: read } = readCallout(callout);
  assert.equal(words, given.words);
  assert.equal(verdict, given.recommendation?.verdict);
  assert.deepEqual(
    read.map(({ id: _own, ...part }) => part),
    given.recommendation?.evidence,
  );
  assert.deepEqual(callout.target[0].selector, given.selectors);
});

test("a note has no verdict and no evidence, and its links stay apart from both", () => {
  const given = { selectors: savePath, words: "Is this still needed?" };
  const note = newCallout(given, page, at(1));
  assert.deepEqual(readCallout(note), { words: given.words, evidence: [], references: [] });
  const references = [link("https://one.example/guide")];
  const withLink = readCallout(newCallout({ ...given, references }, page, at(1)));
  assert.deepEqual(withLink, { words: given.words, evidence: [], references });
});

test("callouts have letters, also after Z", () => {
  assert.deepEqual([0, 1, 25, 26, 27, 53].map(letterOf), ["A", "B", "Z", "AA", "AB", "BB"]);
});

import assert from "node:assert/strict";
import test from "node:test";

import { letterOf, type NewCallout, type NewEvidence, newCallout, readCallout } from "./callout.ts";
import { at, page } from "./fixtures/conversation.ts";
import { isProven } from "./proof.ts";

const link = (address: string) => ({ name: address, address });
const evidence = (label: string, words: string, ...addresses: readonly string[]) => ({
  label,
  words,
  links: addresses.map(link),
});

test("a verdict rests on a measurement or on three sites", () => {
  const [one, other, third] = [
    "https://one.example/a",
    "https://two.example",
    "https://three.example",
  ];
  const isVerdictProven = (...given: NewEvidence[]): boolean =>
    isProven({ recommendation: { verdict: "Make it larger.", evidence: given } });
  assert.ok(isVerdictProven(evidence("Measurement", "24 px")));
  assert.ok(isVerdictProven(evidence("For", "", one, other), evidence("Against", "", third)));
  assert.ok(!isVerdictProven());
  assert.ok(!isVerdictProven(evidence("Measurement", "")));
  assert.ok(!isVerdictProven(evidence("Doubt", "It may differ on a phone.")));
  const samePlace = evidence("Sources", "", one, "https://one.example/b", other);
  assert.ok(!isVerdictProven(samePlace), "two pages of one site are one source");
  assert.ok(isProven({}), "a note claims nothing");
});

test("a callout says the same after it was stored, each part under its label", () => {
  const given: NewCallout = {
    selector: "#save",
    quote: "Save",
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
  assert.deepEqual(callout.target[0].selector, [
    { type: "CssSelector", value: "#save" },
    { type: "TextQuoteSelector", exact: "Save" },
  ]);
});

test("a note has no verdict and no evidence", () => {
  const note = newCallout({ selector: "#save", words: "Is this still needed?" }, page, at(1));
  assert.deepEqual(readCallout(note), { words: "Is this still needed?", evidence: [] });
});

test("callouts have letters, also after Z", () => {
  assert.deepEqual([0, 1, 25, 26, 27, 53].map(letterOf), ["A", "B", "Z", "AA", "AB", "BB"]);
});

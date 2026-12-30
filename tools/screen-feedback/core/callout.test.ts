import assert from "node:assert/strict";
import test from "node:test";

import { letterOf, type NewCallout, newCallout, readCallout } from "./callout.ts";
import { at, page } from "./fixtures/conversation.ts";
import { isProven } from "./proof.ts";

const link = (address: string) => ({ name: address, address });
const evidence = (label: string, words: string, ...addresses: readonly string[]) => ({
  label,
  words,
  links: addresses.map(link),
});

test("a callout rests on a measurement or on three sites", () => {
  const [one, other, third] = [
    "https://one.example/a",
    "https://two.example",
    "https://three.example",
  ];
  assert.ok(isProven({ evidence: [evidence("Measurement", "24 px")] }));
  assert.ok(
    isProven({ evidence: [evidence("For", "", one, other), evidence("Against", "", third)] }),
  );
  assert.ok(!isProven({ evidence: [] }));
  assert.ok(!isProven({ evidence: [evidence("Measurement", "")] }));
  assert.ok(!isProven({ evidence: [evidence("Doubt", "It may differ on a phone.")] }));
  const samePlace = evidence("Sources", "", one, "https://one.example/b", other);
  assert.ok(!isProven({ evidence: [samePlace] }), "two pages of one site are one source");
});

test("a callout says the same after it was stored, each part under its label", () => {
  const given: NewCallout = {
    selector: "#save",
    quote: "Save",
    words: "Too small.\nA finger needs more.\nMake it 44 px high.",
    evidence: [
      evidence("Measurement", "24 px high.\n90 px wide."),
      evidence("Sources", "", "https://one.example", "https://two.example"),
    ],
  };
  const callout = newCallout(given, page, at(1));
  const { words, evidence: read } = readCallout(callout);
  assert.equal(words, given.words);
  assert.deepEqual(
    read.map(({ id: _own, ...part }) => part),
    given.evidence,
  );
  assert.deepEqual(callout.target[0].selector, [
    { type: "CssSelector", value: "#save" },
    { type: "TextQuoteSelector", exact: "Save" },
  ]);
});

test("callouts have letters, also after Z", () => {
  assert.deepEqual([0, 1, 25, 26, 27, 53].map(letterOf), ["A", "B", "Z", "AA", "AB", "BB"]);
});

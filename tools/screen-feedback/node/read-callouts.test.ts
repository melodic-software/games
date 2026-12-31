import assert from "node:assert/strict";
import test from "node:test";

import { exampleOfCallout, exampleOfNote, readCallouts } from "./read-callouts.ts";

const refuses = (given: unknown, reason: RegExp): void =>
  assert.throws(() => readCallouts(JSON.stringify(given)), reason);
const evidence = (part: object): object[] => [
  { selector: "p", words: "Long", verdict: "Shorten it", evidence: [part] },
];

test("callouts are read as they are written, and none is a list too", () => {
  assert.deepEqual(readCallouts("[]"), []);
  const [split] = readCallouts('[{"quote":"Three\\n  parcels","words":"Too few"}]');
  assert.equal(split?.quote, "Three parcels");
  assert.deepEqual(readCallouts(`[${exampleOfCallout}, ${exampleOfNote}]`), [
    {
      selector: "#save",
      words: "Too small for a finger",
      recommendation: {
        verdict: "Make it 44 px high",
        evidence: [{ label: "Measurement", words: "24 px high", links: [] }],
      },
    },
    { selector: "#import", words: "This is where the import starts" },
  ]);
  const guide =
    '{"selector":"p","words":"As in our guide","links":[{"address":"https://one.example/a"}]}';
  assert.deepEqual(readCallouts(`[${guide}]`)[0]?.references, [
    { address: "https://one.example/a", name: "one.example" },
  ]);
  const [read] = readCallouts(
    JSON.stringify(evidence({ label: "Sources", links: [{ address: "https://one.example/a" }] })),
  );
  assert.deepEqual(read?.recommendation?.evidence[0]?.links, [
    { address: "https://one.example/a", name: "one.example" },
  ]);
});

test("a mistake in a callout is named, and nothing is guessed", () => {
  assert.throws(() => readCallouts("not JSON"), /a list in JSON/);
  refuses({ selector: "p", words: "Long" }, /a list in JSON/);
  refuses([{ words: "Long" }], /"selector" or "quote"/);
  refuses([{ selector: "p", text: "Long" }], /no "text"/);
  refuses([{ selector: "p", words: " " }], /needs "words"/);
  refuses([{ selector: "p", words: ["Long"] }], /"words" of Callout A is a text/);
  const claim = { selector: "p", words: "Long", evidence: [{ label: "S", words: "24 px" }] };
  refuses([{ selector: "p", words: "Long" }, claim], /Callout B has evidence, but no "verdict"/);
  const [verdict] = evidence({ label: "S", words: "24 px" });
  const links = [{ address: "https://one.example/a" }];
  refuses([{ ...verdict, links }], /Callout A has a "verdict", so its links stand in .* evidence/);
  refuses(evidence({ label: "Doubt" }), /"Doubt" needs words or links/);
  refuses(evidence({ label: "S", links: [{ address: "javascript:alert(1)" }] }), /https:/);
});

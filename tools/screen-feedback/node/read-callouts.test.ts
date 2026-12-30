import assert from "node:assert/strict";
import test from "node:test";

import { exampleOfCallout, readCallouts } from "./read-callouts.ts";

const refuses = (given: unknown, reason: RegExp): void =>
  assert.throws(() => readCallouts(JSON.stringify(given)), reason);
const evidence = (part: object): object[] => [{ selector: "p", words: "Long", evidence: [part] }];

test("callouts are read as they are written, and none is a list too", () => {
  assert.deepEqual(readCallouts("[]"), []);
  const [split] = readCallouts('[{"quote":"Three\\n  parcels","words":"Too few"}]');
  assert.equal(split?.quote, "Three parcels");
  assert.deepEqual(readCallouts(`[${exampleOfCallout}]`), [
    {
      selector: "#save",
      words: "Too small for a finger",
      evidence: [{ label: "Measurement", words: "24 px high", links: [] }],
    },
  ]);
  const [read] = readCallouts(
    JSON.stringify(evidence({ label: "Sources", links: [{ address: "https://one.example/a" }] })),
  );
  assert.deepEqual(read?.evidence[0]?.links, [
    { address: "https://one.example/a", name: "one.example" },
  ]);
});

test("a mistake in a callout is named, and nothing is guessed", () => {
  assert.throws(() => readCallouts("not JSON"), /a list in JSON/);
  refuses({ selector: "p", words: "Long" }, /a list in JSON/);
  refuses([{ words: "Long" }], /"selector" or "quote"/);
  refuses([{ selector: "p", text: "Long" }], /no "text"/);
  refuses([{ selector: "p", words: " " }], /needs "words"/);
  refuses([{ selector: "p", words: ["Long"] }], /"words" of A callout is a text/);
  refuses(evidence({ label: "Doubt" }), /"Doubt" needs words or links/);
  refuses(evidence({ label: "S", links: [{ address: "javascript:alert(1)" }] }), /https:/);
});

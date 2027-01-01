import assert from "node:assert/strict";
import test from "node:test";

import { exampleOfCallout, exampleOfNote, readCallouts } from "./read-callouts.ts";

const refuses = (given: unknown, reason: RegExp): void =>
  assert.throws(() => readCallouts(JSON.stringify(given)), reason);
const evidence = (part: object): object[] => [
  { selector: "p", text: "Long", finding: "Shorten it", evidence: [part] },
];

test("callouts are read as they are written, and none is a list too", () => {
  assert.deepEqual(readCallouts("[]"), []);
  const [split] = readCallouts('[{"quote":"Three\\n  parcels","text":"Too few"}]');
  assert.equal(split?.quote, "Three parcels");
  assert.deepEqual(readCallouts(`[${exampleOfCallout}, ${exampleOfNote}]`), [
    {
      selector: "#save",
      text: "Too small for a finger",
      finding: {
        text: "Make it 44 px high",
        evidence: [{ label: "Measurement", text: "24 px high", links: [] }],
      },
    },
    { selector: "#import", text: "This is where the import starts" },
  ]);
  const guide =
    '{"selector":"p","text":"As in our guide","links":[{"url":"https://one.example/a"}]}';
  assert.deepEqual(readCallouts(`[${guide}]`)[0]?.references, [
    { url: "https://one.example/a", name: "one.example" },
  ]);
  const [read] = readCallouts(
    JSON.stringify(evidence({ label: "Sources", links: [{ url: "https://one.example/a" }] })),
  );
  assert.deepEqual(read?.finding?.evidence[0]?.links, [
    { url: "https://one.example/a", name: "one.example" },
  ]);
});

test("a mistake in a callout is named, and nothing is guessed", () => {
  assert.throws(() => readCallouts("not JSON"), /a list in JSON/);
  refuses({ selector: "p", text: "Long" }, /a list in JSON/);
  refuses([{ text: "Long" }], /"selector" or "quote"/);
  refuses([{ selector: "p", words: "Long" }], /no "words"/);
  refuses([{ selector: "p", text: " " }], /needs "text"/);
  refuses([{ selector: "p", text: ["Long"] }], /"text" of Callout A is a text/);
  const claim = { selector: "p", text: "Long", evidence: [{ label: "S", text: "24 px" }] };
  refuses([{ selector: "p", text: "Long" }, claim], /Callout B has evidence, but no "finding"/);
  const [finding] = evidence({ label: "S", text: "24 px" });
  const links = [{ url: "https://one.example/a" }];
  refuses([{ ...finding, links }], /Callout A has a "finding", so its links stand in .* evidence/);
  refuses(evidence({ label: "Doubt" }), /"Doubt" needs text or links/);
  refuses(evidence({ label: "S", links: [{ url: "javascript:alert(1)" }] }), /https:/);
});

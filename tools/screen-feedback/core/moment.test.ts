import assert from "node:assert/strict";
import test from "node:test";

import { limits } from "./limits.ts";
import { quoteOf } from "./moment.ts";

const rows = "QD-1042 Inge Northgate 0.8 kg QD-1045 Omar Northgate 0.8 kg";
const partOf = (text: string, words: string, from = 0) => {
  const start = text.indexOf(words, from);
  return { start, end: start + words.length };
};

test("two rows show the same text, and each quote tells which row it is", () => {
  const row = { start: rows.indexOf("QD-1045"), end: rows.length };
  assert.deepEqual(quoteOf(rows, partOf(rows, "Northgate", row.start), row), {
    type: "TextQuoteSelector",
    exact: "Northgate",
    prefix: "QD-1045 Omar ",
    suffix: " 0.8 kg",
  });
});

test("without a row, a quote takes words around it until it stands there once", () => {
  assert.equal(quoteOf(rows, partOf(rows, "Omar")).prefix, undefined);
  assert.equal(quoteOf(rows, partOf(rows, "Northgate")).prefix, "Inge ");
  assert.deepEqual(quoteOf("a a a", { start: 0, end: 1 }), {
    type: "TextQuoteSelector",
    exact: "a",
    suffix: " a a",
  });
});

test("a page that says the same everywhere is not quoted as a whole", () => {
  const same = "saved ".repeat(5000).trim();
  const { suffix = "" } = quoteOf(same, partOf(same, "saved", 6000));
  assert.equal(suffix.trim().split(" ").length, limits.wordsAroundQuote);
});

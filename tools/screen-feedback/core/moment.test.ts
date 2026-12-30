import assert from "node:assert/strict";
import test from "node:test";

import { at, page, spot } from "./fixtures/conversation.ts";
import type { Action } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import { actionRecorder, quoteOf, type Seen } from "./moment.ts";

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

const did = (action: Action): Seen => ({ type: "action", action });
const pressed = (key: string): Action => ({ at: at(1), action: "key", key });
const down = (key: string): Seen => ({ type: "modifier-down", key, at: at(1) });
const up: Seen = { type: "modifier-up" };
const click: Action = { at: at(1), action: "click", on: spot(31) };

function recorded(...seen: Seen[]): readonly Action[] {
  const recorder = actionRecorder();
  seen.forEach(recorder.see);
  return recorder.actions;
}

test("the way to a shortcut of the tool is not an action", () => {
  const shortcut = [down("Alt"), down("Alt+Shift"), { type: "private" } as const, up, up];
  assert.deepEqual(recorded(did(click), ...shortcut), [click]);
});

test("a modifier that is meant for the page is an action", () => {
  assert.deepEqual(recorded(down("Shift"), up), [pressed("Shift")]);
  assert.deepEqual(recorded(down("Shift"), did(click)), [pressed("Shift"), click]);
  assert.deepEqual(recorded(down("Control"), did(pressed("Control+S")), up), [
    pressed("Control+S"),
  ]);
});

test("the last actions are kept, and the first one shows whether others were dropped", () => {
  const open: Action = { at: at(0), action: "open", address: page };
  const clicks = (count: number): Seen[] => Array.from({ length: count }, () => did(click));
  assert.equal(recorded(did(open), ...clicks(limits.actions - 1))[0], open);
  assert.deepEqual(
    recorded(did(open), ...clicks(limits.actions)),
    Array.from({ length: limits.actions }, () => click),
  );
});

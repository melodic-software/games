import assert from "node:assert/strict";
import test from "node:test";

import { isWorthSending, withoutStep } from "./compose.ts";
import { comment, id, target } from "./fixtures/conversation.ts";
import type { Comment, TextQuoteSelector } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import { toolSource } from "./own-targets.ts";
import { whyNotSent } from "./sendable.ts";
import { suggestedEditsOf, withSuggestedEdit, wordsToReplace } from "./suggested-edit.ts";

const quote: TextQuoteSelector = { type: "TextQuoteSelector", exact: "Three parcels" };
const marked = (selector: TextQuoteSelector): Comment["target"][0] => ({
  ...target(31),
  selector: [selector],
});
const quoting = (selector: TextQuoteSelector): Comment =>
  comment(1, "", { target: [marked(selector)] });

test("only words that are quoted whole can be replaced", () => {
  assert.equal(wordsToReplace(marked(quote)), "Three parcels");
  assert.equal(wordsToReplace(marked({ ...quote, "sf:part": "beginning" })), undefined);
  assert.equal(wordsToReplace(target(31)), undefined);
});

test("the same words are no suggestion, and none at all are one", () => {
  const { id } = target(31);
  const change = (to: string): Comment => withSuggestedEdit(quoting(quote), { target: id, to });
  assert.equal(isWorthSending(change("")), true);
  assert.deepEqual(suggestedEditsOf(change("")), [{ target: id, from: "Three parcels", to: "" }]);
  assert.deepEqual(suggestedEditsOf(change("Three parcels")), []);
  assert.deepEqual(
    withSuggestedEdit(change("Two"), { target: id, to: undefined }).body,
    quoting(quote).body,
  );
});

test("words of the tool and of a callout are not the page's, so they are not replaced", () => {
  const scope = "https://example.com/page";
  assert.equal(wordsToReplace({ ...marked(quote), source: toolSource, scope }), undefined);
  assert.equal(wordsToReplace({ ...marked(quote), source: id(9), scope }), undefined);
});

test("taking back a mark keeps the new words of the others", () => {
  const first = quoting(quote);
  const second = { ...marked({ ...quote, exact: "Two" }), id: id(32) };
  const both = { ...first, target: [...first.target, second] satisfies Comment["target"] };
  const suggested = withSuggestedEdit(withSuggestedEdit(both, { target: id(31), to: "Four" }), {
    target: id(32),
    to: "Five",
  });
  const left = withoutStep(suggested, { before: first, after: both });
  assert.deepEqual(suggestedEditsOf(left), [{ target: id(31), from: "Three parcels", to: "Four" }]);
  assert.equal(left.body.length, first.body.length + 1);
  const again = withoutStep(left, { before: suggested, after: left });
  assert.deepEqual(
    suggestedEditsOf(again).map(({ to }) => to),
    ["Four", "Five"],
  );
});

test("new words can be too long like others", () => {
  const long = withSuggestedEdit(quoting(quote), {
    target: id(31),
    to: "a".repeat(limits.letters + 1),
  });
  assert.equal(whyNotSent(long, { threads: new Map() }, []), "too-long");
});

test("new words for one of several marks replace only the earlier ones for that mark", () => {
  const second = { ...marked({ ...quote, exact: "Two" }), id: id(32) };
  const both = { ...quoting(quote), target: [marked(quote), second] satisfies Comment["target"] };
  const suggested = [
    [id(31), "Four"],
    [id(32), "Five"],
    [id(31), "Six"],
  ].reduce((all, [target = "", to]) => withSuggestedEdit(all, { target, to }), both as Comment);
  assert.deepEqual(
    suggestedEditsOf(suggested).map(({ target, to }) => [target, to]),
    [
      [id(32), "Five"],
      [id(31), "Six"],
    ],
  );
});

import assert from "node:assert/strict";
import test from "node:test";

import { isWorthSending } from "./compose.ts";
import { comment, target } from "./fixtures/conversation.ts";
import type { Comment, TextQuoteSelector } from "./generated/feedback-log.ts";
import { rewordingsOf, withRewording, wordsToReplace } from "./rewording.ts";

const quote: TextQuoteSelector = { type: "TextQuoteSelector", exact: "Three parcels" };
const quoting = (selector: TextQuoteSelector): Comment =>
  comment(1, "", { target: [{ ...target(31), selector: [selector] }] });

test("only words that are quoted whole can be replaced", () => {
  assert.equal(wordsToReplace({ selector: [quote] }), "Three parcels");
  assert.equal(wordsToReplace({ selector: [{ ...quote, "sf:part": "beginning" }] }), undefined);
  assert.equal(wordsToReplace(target(31)), undefined);
});

test("the same words are no suggestion, and none at all are one", () => {
  const { id } = target(31);
  const change = (to: string): Comment => withRewording(quoting(quote), { target: id, to });
  assert.equal(isWorthSending(change("")), true);
  assert.deepEqual(rewordingsOf(change("")), [{ target: id, from: "Three parcels", to: "" }]);
  assert.deepEqual(rewordingsOf(change("Three parcels")), []);
  assert.deepEqual(
    withRewording(change("Two"), { target: id, to: undefined }).body,
    quoting(quote).body,
  );
});

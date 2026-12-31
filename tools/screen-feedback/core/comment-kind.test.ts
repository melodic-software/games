import assert from "node:assert/strict";
import test from "node:test";

import { newComment } from "./annotation.ts";
import { kindOf, withKind } from "./comment-kind.ts";
import { withWords, wordsOf } from "./words.ts";

const page = {
  type: "SpecificResource",
  id: "urn:uuid:1",
  source: "https://example.com/",
} as const;

test("a comment has the kind that was chosen last, and keeps its words", () => {
  const plain = withWords(newComment(page), "Too dark");
  assert.equal(kindOf(plain), undefined);
  const changed = withKind(withKind(plain, "keep"), "change");
  assert.equal(kindOf(changed), "change");
  assert.equal(wordsOf(changed), "Too dark");
  assert.equal(changed.body.length, 2);
  assert.equal(kindOf(withWords(changed, "Too light")), "change");
});

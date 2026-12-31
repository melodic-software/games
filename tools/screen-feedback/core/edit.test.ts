import assert from "node:assert/strict";
import { test } from "node:test";

import { contentOf, whatIsNewer } from "./edit.ts";
import { comment, snapshot, target, withdrawn } from "./fixtures/conversation.ts";

const [wider, narrower, higher] = ["Wider", "Narrower", "Higher"].map((words) => comment(1, words));
assert.ok(wider && narrower && higher);

test("only an edit that knows the stored version replaces it", () => {
  const basedOn = contentOf(wider);
  assert.equal(whatIsNewer({ item: wider }, undefined), "edit", "new");
  assert.equal(whatIsNewer({ item: narrower, basedOn }, wider), "edit");
  assert.equal(whatIsNewer({ item: narrower, basedOn }, higher), "both");
  assert.equal(whatIsNewer({ item: narrower, basedOn }, { ...wider, ...withdrawn }), "both");
  assert.equal(whatIsNewer({ item: narrower, basedOn }, narrower), "stored", "both say the same");
});

test("an edit replaces its own older version that was stored without an answer", () => {
  const given = { basedOn: contentOf(wider), unanswered: [contentOf(higher)] };
  assert.equal(whatIsNewer({ item: narrower, ...given }, higher), "edit");
  assert.equal(whatIsNewer({ item: wider, ...given }, higher), "edit", "changed there and back");
  assert.equal(whatIsNewer({ item: higher, ...given }, higher), "stored");
  assert.equal(whatIsNewer({ item: narrower, ...given }, comment(1, "Other")), "both");
});

test("what a window only looked at changes nothing, also when it was deleted meanwhile", () => {
  const basedOn = contentOf(wider);
  assert.equal(whatIsNewer({ item: wider, basedOn }, narrower), "stored");
  assert.equal(whatIsNewer({ item: wider, basedOn }, undefined), "stored");
  assert.equal(whatIsNewer({ item: narrower, basedOn }, undefined), "edit", "its own words stay");
});

test("a mark, a choice and the words are content, and a time or no words at all are not", () => {
  const { body, ...rest } = wider;
  assert.notEqual(contentOf({ ...wider, target: [target(31)] }), contentOf(wider));
  const choice = { type: "TextualBody", purpose: "classifying", value: "fix" } as const;
  assert.notEqual(contentOf({ ...wider, body: [...body, choice] }), contentOf(wider));
  assert.equal(contentOf({ ...wider, modified: withdrawn.modified }), contentOf(wider));
  assert.equal(contentOf(comment(1, "")), contentOf({ ...rest, body: [] }));
});

test("another snapshot of the same mark is other content, so neither window's change is lost", () => {
  const shot = (number: number) =>
    comment(1, "Wider", { target: [{ ...target(31), state: snapshot(number) }] });
  assert.notEqual(contentOf(shot(41)), contentOf(shot(40)));
  const given = { item: comment(1, "Narrower"), basedOn: contentOf(shot(40)) };
  assert.equal(whatIsNewer(given, shot(41)), "both");
});

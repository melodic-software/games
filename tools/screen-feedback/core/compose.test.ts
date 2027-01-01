import assert from "node:assert/strict";
import test from "node:test";

import { type Editing, isWorthSending, type Mark, withMark } from "./compose.ts";
import { at, comment, id, page, reply, target, withdrawn } from "./fixtures/conversation.ts";
import type { Comment, Origin, Snapshot } from "./generated/feedback-log.ts";

const click = { isClick: true, isJoining: false };
const drag = { isClick: false, isJoining: false };
const joining = { isClick: true, isJoining: true };
const snapshot: Snapshot = {
  type: "TimeState",
  id: id(40),
  sourceDate: at(1),
  "sf:snapshot": {
    address: page,
    window: { width: 1280, height: 800, pixelRatio: 1 },
    actions: [],
  },
};
const mark = (number: number): Mark => ({ target: { ...target(number), state: snapshot } });
const saying = ({ comment: { body, ...rest }, isOneClick }: Editing): Editing => ({
  comment: { ...rest, body: [...comment(1, "Too small").body, ...body] },
  isOneClick,
});
const targetsOf = ({ comment: { target } }: Editing): string[] => target.map((one) => one.id);

const clicked = withMark(undefined, mark(31), click);

test("click, say, click, say gives two comments", () => {
  const complete = saying(clicked);
  for (const gesture of [click, drag]) {
    const next = withMark(complete, mark(32), gesture);
    assert.notEqual(next.comment.id, complete.comment.id);
    assert.deepEqual([targetsOf(next), next.comment.body], [[id(32)], []]);
  }
});

test("say, click gives one comment, with the mark in place of the whole page", () => {
  const said = { comment: comment(1, "Too small"), isOneClick: false };
  const marked = withMark(said, mark(31), click);
  assert.deepEqual([marked.comment.id, targetsOf(marked)], [id(1), [id(31)]]);
  assert.deepEqual(marked.comment.body, said.comment.body);
});

test("without words, a click corrects one click and nothing else", () => {
  assert.deepEqual(targetsOf(withMark(clicked, mark(32), click)), [id(32)]);
  const drawn = withMark(undefined, mark(31), drag);
  assert.deepEqual(targetsOf(withMark(drawn, mark(32), click)), [id(31), id(32)]);
  const two = withMark(clicked, mark(32), joining);
  assert.deepEqual(targetsOf(withMark(two, mark(33), click)), [id(31), id(32), id(33)]);
});

test("a drawing, and any mark that should join, joins", () => {
  assert.deepEqual(targetsOf(withMark(clicked, mark(32), drag)), [id(31), id(32)]);
  assert.deepEqual(targetsOf(withMark(saying(clicked), mark(32), joining)), [id(31), id(32)]);
});

test("a corrected click takes along what was said about it", () => {
  const label: Mark = {
    ...mark(31),
    about: { type: "TextualBody", purpose: "commenting", value: "here", "sf:at": id(31) },
  };
  const next = withMark(withMark(undefined, label, click), mark(32), click);
  assert.deepEqual(next.comment.body, []);
});

test("each arrow says which mark it points at", () => {
  const from = (number: number): Origin => ({
    type: "SpecificResource",
    purpose: "linking",
    source: page,
    selector: [{ type: "CssSelector", value: `#from-${number}` }],
    "sf:at": id(number),
  });
  const one = withMark(undefined, { ...mark(31), about: from(31) }, drag);
  const two = withMark(one, { ...mark(32), about: from(32) }, drag);
  assert.deepEqual(two.comment.body, [from(31), from(32)]);
});

test("a comment holds each snapshot once, also after its first mark was corrected", () => {
  const corrected = withMark(clicked, mark(32), click);
  const two = withMark(corrected, mark(33), joining);
  const later = { ...snapshot, id: id(41) };
  const three = withMark(two, { target: { ...target(34), state: later } }, joining);
  assert.deepEqual(
    three.comment.target.map(({ state }) => state),
    [snapshot, snapshot.id, later],
  );
});

test("words, a mark, a file, a goal or a value is worth sending; a choice alone is not", () => {
  const holding = (...body: Comment["body"]): boolean => isWorthSending(comment(1, "", { body }));
  assert.equal(isWorthSending(comment(1, " ")), false);
  assert.equal(
    holding({ type: "TextualBody", purpose: "classifying", value: "fix" }),
    false,
    "a choice",
  );
  assert.ok(isWorthSending(comment(1, "Slow")));
  assert.ok(isWorthSending(clicked.comment));
  assert.ok(holding({ type: "Image", id: id(70), format: "image/png" }));
  assert.ok(
    holding({ type: "TextualBody", purpose: "editing", format: "application/json", value: "[]" }),
  );
  assert.ok(isWorthSending(reply(2, 1)));
  assert.ok(isWorthSending(comment(1, "", withdrawn)), "withdrawing needs no words");
});

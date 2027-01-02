import assert from "node:assert/strict";
import test from "node:test";

import {
  hasMark,
  isWorthSending,
  type Mark,
  withMark,
  withMarkChanged,
  withoutMark,
  withoutStep,
} from "./compose.ts";
import { at, comment, id, page, reply, target, withdrawn } from "./fixtures/conversation.ts";
import type { Comment, Origin, Snapshot } from "./generated/feedback-log.ts";

const next = { isJoining: false };
const joining = { isJoining: true };
const snapshot: Snapshot = {
  type: "TimeState",
  id: id(40),
  sourceDate: at(1),
  "sf:snapshot": {
    url: page,
    viewport: { width: 1280, height: 800, pixelRatio: 1 },
    breadcrumbs: [],
  },
};
const mark = (number: number): Mark => ({ target: { ...target(number), state: snapshot } });
const saying = (marked: Comment): Comment => ({
  ...marked,
  body: [...comment(1, "Too small").body, ...marked.body],
});
const targetsOf = ({ target }: Comment): string[] => target.map((one) => one.id);

const clicked = withMark(undefined, mark(31), next);

test("click, say, click, say gives two comments", () => {
  const complete = saying(clicked);
  const other = withMark(complete, mark(32), next);
  assert.notEqual(other.id, complete.id);
  assert.deepEqual([targetsOf(other), other.body], [[id(32)], []]);
});

test("say, click gives one comment, with the mark in place of the whole page", () => {
  const said = comment(1, "Too small");
  const marked = withMark(said, mark(31), next);
  assert.deepEqual([marked.id, targetsOf(marked)], [id(1), [id(31)]]);
  assert.deepEqual(marked.body, said.body);
});

test("until there are words every mark joins, and undo takes only the last one", () => {
  const two = withMark(clicked, mark(32), next);
  const three = withMark(two, mark(33), next);
  assert.equal(three.id, clicked.id);
  assert.deepEqual(targetsOf(three), [id(31), id(32), id(33)]);
  assert.deepEqual(withoutStep(two, { before: clicked, after: two }), clicked);
});

test("with words a mark joins only when the person asks for it", () => {
  assert.deepEqual(targetsOf(withMark(saying(clicked), mark(32), joining)), [id(31), id(32)]);
});

test("the same thing clicked twice is one mark", () => {
  const two = withMark(clicked, mark(32), next);
  const again: Mark = { target: { ...target(31), id: id(33) } };
  assert.equal(withMark(two, again, next), two);
});

test("a comment on a callout adds the callout to the mark that the thing has already", () => {
  const answering = (number: number): Mark => ({
    target: { ...target(31), id: id(33), "sf:covers": [id(number)] },
  });
  const once = withMark(clicked, answering(7), next);
  assert.deepEqual([targetsOf(once), once.target[0]["sf:covers"]], [[id(31)], [id(7)]]);
  assert.equal(withMark(once, answering(7), next), once);
  assert.deepEqual(withMark(once, answering(8), next).target[0]["sf:covers"], [id(7), id(8)]);
});

test("each arrow says which mark it points at, and goes with it", () => {
  const from = (number: number): Origin => ({
    type: "SpecificResource",
    purpose: "linking",
    source: page,
    selector: [{ type: "CssSelector", value: `#from-${number}` }],
    "sf:target": id(number),
  });
  const one = withMark(undefined, { ...mark(31), about: from(31) }, next);
  const two = withMark(one, { ...mark(32), about: from(32) }, next);
  assert.deepEqual(two.body, [from(31), from(32)]);

  const undone = withoutStep(two, { before: one, after: two });
  assert.deepEqual([undone.target, undone.body], [one.target, [from(31)]]);
  const without = withoutStep(undone, { before: undefined, after: one });
  assert.deepEqual([hasMark(without), without.body], [false, []]);
});

test("a mark that goes takes what is only about it, and its snapshot stays for the others", () => {
  const two = withMark(clicked, mark(32), joining);
  const one = withoutMark(two, id(31));
  assert.deepEqual([targetsOf(one), one.target[0].state], [[id(32)], snapshot]);
  assert.equal(hasMark(withoutMark(one, id(32))), false);
  assert.deepEqual(targetsOf(withoutStep(one, { before: two, after: one })), [id(31), id(32)]);
});

test("a comment holds each snapshot once", () => {
  const two = withMark(clicked, mark(33), joining);
  const later = { ...snapshot, id: id(41) };
  const three = withMark(two, { target: { ...target(34), state: later } }, joining);
  assert.deepEqual(
    three.target.map(({ state }) => state),
    [snapshot, snapshot.id, later],
  );
});

test("a mark that is changed keeps its place in the comment, and the others keep their snapshot", () => {
  const two = withMark(clicked, mark(32), joining);
  const later = { ...snapshot, id: id(41) };
  const [first, second] = [{ ...target(35), id: id(31), state: later }, two.target[1]];
  assert.deepEqual(withMarkChanged(two, first).target, [first, { ...second, state: snapshot }]);
});

test("words, a mark, a file or a value is worth sending; a choice alone is not", () => {
  const holding = (...body: Comment["body"]): boolean => isWorthSending(comment(1, "", { body }));
  assert.equal(isWorthSending(comment(1, " ")), false);
  assert.equal(
    holding({ type: "TextualBody", purpose: "classifying", value: "fix" }),
    false,
    "a choice",
  );
  assert.ok(isWorthSending(comment(1, "Slow")));
  assert.ok(isWorthSending(clicked));
  assert.ok(holding({ type: "Image", id: id(70), format: "image/png" }));
  assert.ok(
    holding({ type: "TextualBody", purpose: "editing", format: "application/json", value: "[]" }),
  );
  assert.ok(isWorthSending(reply(2, 1)));
  assert.ok(isWorthSending(comment(1, "", withdrawn)), "withdrawing needs no words");
});

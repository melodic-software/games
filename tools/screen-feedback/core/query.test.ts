import assert from "node:assert/strict";
import test from "node:test";

import {
  acknowledged,
  answered,
  at,
  comment,
  id,
  numbered,
  reply,
  sent,
  withdrawn,
} from "./fixtures/conversation.ts";
import { emptyState, merge, type Thread } from "./log.ts";
import { isUnfinished, knownComments, threadsThatLeft, waitingBatches } from "./query.ts";
import { wordsOf } from "./words.ts";

const state = merge(emptyState, [
  sent(10, comment(1, "Wider"), comment(2, "Slow"), comment(3, "Blue"), comment(6, "Old")),
  acknowledged(10),
  answered(11, { comment: 1, batch: 10 }, "done"),
  answered(12, { comment: 2, batch: 10 }, "question"),
  answered(13, { comment: 6, batch: 10 }, "declined"),
  sent(20, comment(4, "Old words")),
  sent(30, comment(4, "New words", { modified: at(5) })),
  sent(40, reply(5, 3)),
]);
const idsOf = (threads: readonly Thread[]): string[] => threads.map(({ comment: { id } }) => id);

test("each thing waits once, in its newest version, in the batch that brought it", () => {
  assert.deepEqual(
    waitingBatches(state).map((batch) => [batch.id, batch.items.map((item) => item.id)]),
    [
      [id(30), [id(4)]],
      [id(40), [id(5)]],
    ],
  );
});

test("waiting batches come in the order they were sent, also when an older one arrives later", () => {
  const late = merge(emptyState, [
    sent(30, comment(3, "Third")),
    sent(20, comment(2, "Second")),
    sent(10, comment(1, "First")),
  ]);
  assert.deepEqual(
    waitingBatches(late).map((batch) => batch.id),
    [id(10), id(20), id(30)],
  );
});

test("a new agent learns what an earlier one left", () => {
  const known = knownComments({ state, unsent: [], numberedComments: numbered(1, 2, 3, 6, 4) });
  assert.deepEqual(
    [...known.values()].filter(isUnfinished).map(({ key }) => key),
    ["c2"],
  );
});

test("a new agent takes over what is read, in work or a question", () => {
  const left = merge(emptyState, [
    sent(10, comment(1, "Wider"), comment(2, "Slow"), comment(3, "Blue"), comment(4, "Old")),
    acknowledged(10),
    answered(11, { comment: 2, batch: 10 }, "in-progress"),
    answered(12, { comment: 3, batch: 10 }, "question"),
    answered(13, { comment: 4, batch: 10 }, "done"),
  ]);
  const known = knownComments({ state: left, unsent: [], numberedComments: numbered(1, 2, 3, 4) });
  const unfinished = [...known.values()].filter(isUnfinished);
  assert.deepEqual(
    unfinished.map(({ status }) => status),
    ["read", "in-progress", "question"],
  );
});

test("a finished conversation leaves with the next batch and comes back with news", () => {
  assert.deepEqual(idsOf(threadsThatLeft(state)), [id(1), id(6)]);
  const news = merge(state, [answered(50, { comment: 1, batch: 10 }, "done")]);
  assert.deepEqual(idsOf(threadsThatLeft(news)), [id(6)]);
  const back = merge(news, [sent(60, comment(3, "Blue", withdrawn))]);
  assert.deepEqual(idsOf(threadsThatLeft(back)), [id(1), id(6)]);
  assert.deepEqual(idsOf(threadsThatLeft(merge(back, [sent(61, comment(7, "Next"))]))), [
    id(1),
    id(3),
    id(6),
  ]);
});

test("everybody knows a comment by the same number, in its newest words", () => {
  const unsent = [comment(4, "Newest words", { modified: at(6) }), reply(8, 1), comment(9, "New")];
  const wasDropped = 7;
  const numberedComments = numbered(1, 2, wasDropped, 3, 6, 4, 9);
  const known = [...knownComments({ state, unsent, numberedComments }).values()];
  assert.deepEqual(
    known.map((one) => [one.number, wordsOf(one.comment), one.status, one.hasLeft]),
    [
      [1, "Wider", "unsent", false],
      [2, "Slow", "question", false],
      [4, "Blue", "sent", false],
      [5, "Old", "declined", true],
      [6, "Newest words", "unsent", false],
      [7, "New", "unsent", false],
    ],
  );
  assert.deepEqual(known[0]?.unsent, [reply(8, 1)]);
});

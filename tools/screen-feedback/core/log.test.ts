import assert from "node:assert/strict";
import test from "node:test";

import {
  acknowledged,
  answered,
  at,
  comment,
  id,
  page,
  reply,
  sent,
  takenBack,
} from "./fixtures/conversation.ts";
import type { Fact } from "./generated/feedback-log.ts";
import { emptyState, merge, type State, statusOf } from "./log.ts";
import { waitingBatches } from "./query.ts";

const after = (...facts: Fact[]): State => merge(emptyState, facts);
const threadIn = ({ threads }: State, number = 1) =>
  threads.get(id(number)) ?? assert.fail(`There is no comment ${number}.`);
const statusIn = (state: State, number?: number) => statusOf(threadIn(state, number));
const waitingIn = (state: State): string[] =>
  waitingBatches(state).flatMap(({ items }) => items.map((item) => item.id));
const adding = (state: State, fact: Fact) => () => merge(state, [fact]);

const wider = sent(90, comment(1, "Wider"));
const narrower = sent(91, comment(1, "Narrower", { modified: at(5) }));
const done = [wider, acknowledged(90), answered(50, 1, "done")] as const;

test("the newest thing that was said decides the status", () => {
  assert.equal(statusIn(after(wider)), "sent");
  assert.equal(statusIn(after(wider, acknowledged(90))), "received");
  assert.equal(statusIn(after(...done)), "done");
  assert.equal(statusIn(after(...done, narrower)), "sent");
  assert.equal(statusIn(after(...done, narrower, acknowledged(91))), "received");
  assert.equal(statusIn(after(wider, narrower, acknowledged(90))), "sent", "the old version");
});

test("a reply that is taken back leaves the conversation as it was before", () => {
  const talk = [...done, sent(92, reply(2, 1)), acknowledged(92)];
  assert.equal(statusIn(after(...talk)), "received");
  const back = after(...talk, sent(93, reply(2, 1, takenBack)), acknowledged(93));
  assert.equal(statusIn(back), "done");
});

test("a comment that is taken back takes no answer", () => {
  const back = after(wider, sent(93, comment(1, "Wider", takenBack)), acknowledged(93));
  assert.equal(statusIn(back), "withdrawn");
  assert.throws(adding(back, answered(50, 1, "done")), { reason: "comment-withdrawn" });
});

test("a log can be read again, whole or in part and in any order", () => {
  const facts = [
    sent(90, comment(1, "Wider"), comment(3, "Slow")),
    acknowledged(90),
    answered(50, 1, "done"),
    answered(51, 3, "working"),
    narrower,
  ];
  const all = after(...facts);
  assert.equal(merge(all, facts), all);
  const ofThird = [sent(90, comment(3, "Slow")), acknowledged(90), answered(51, 3, "working")];
  assert.equal(merge(all, ofThird), all);
  const both = merge(after(...ofThird), facts);
  assert.deepEqual([statusIn(both), statusIn(both, 3)], ["sent", "working"]);
});

test("an older version never wins, whichever batch brings it", () => {
  const again = after(wider, narrower, sent(94, comment(1, "Wider")));
  assert.equal(threadIn(again).comment.body[0], threadIn(after(narrower)).comment.body[0]);
  assert.equal(statusIn(after(...done, sent(94, comment(1, "Wider")))), "done");
});

test("what is missing from a batch still waits when the rest of it comes", () => {
  const some = after(sent(90, comment(1, "Wider")), acknowledged(90));
  assert.deepEqual(waitingIn(some), []);
  assert.deepEqual(waitingIn(merge(some, [sent(90, comment(1, "Wider"), comment(3, "Slow"))])), [
    id(3),
  ]);
});

test("a reply cannot begin a conversation, but may come before its comment in a batch", () => {
  assert.throws(adding(emptyState, sent(92, reply(2, 1))), { reason: "comment-unknown" });
  assert.deepEqual(waitingIn(after(sent(92, reply(2, 1), comment(1, "Wider")))), [id(1), id(2)]);
});

test("an answer cannot hide what the agent has not read", () => {
  assert.throws(adding(after(wider), answered(50, 1, "done")), {
    reason: "batch-not-acknowledged",
  });
  assert.throws(adding(after(wider, acknowledged(90), narrower), answered(50, 1, "done")), {
    reason: "batch-not-acknowledged",
  });
  assert.throws(adding(after(wider), acknowledged(77)), { reason: "batch-unknown" });
});

test("a question has words", () => {
  assert.throws(adding(after(wider, acknowledged(90)), answered(50, 1, "question", " ")), {
    reason: "no-words",
  });
});

test("a finished conversation leaves with the next batch and comes back with news", () => {
  const next = after(...done, sent(95, comment(3, "Slow")));
  assert.deepEqual([threadIn(next).hasLeft, threadIn(next, 3).hasLeft], [true, false]);
  assert.equal(threadIn(merge(next, [answered(52, 1, "question")])).hasLeft, false);
});

test("older callouts never take the place of newer ones", () => {
  const explained = (minute: number): Fact => ({
    type: "explained",
    page,
    at: at(minute),
    callouts: [],
  });
  const state = after(explained(2), explained(1));
  assert.equal(state.explained.get(page)?.at, at(2));
});

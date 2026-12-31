import assert from "node:assert/strict";
import test from "node:test";

import { readCallout } from "./callout.ts";
import {
  acknowledged,
  answered,
  at,
  comment,
  explained,
  id,
  page,
  reply,
  sent,
  withdrawn,
} from "./fixtures/conversation.ts";
import type { Fact } from "./generated/feedback-log.ts";
import { batchToAnswer, commentThreads, emptyState, merge, type State, statusOf } from "./log.ts";
import { waitingBatches } from "./query.ts";

const after = (...facts: Fact[]): State => merge(emptyState, facts);
const threadIn = (state: State, number = 1) =>
  commentThreads(state).find(({ comment: one }) => one.id === id(number)) ??
  assert.fail(`There is no comment ${number}.`);
const statusIn = (state: State, number?: number) => statusOf(threadIn(state, number));
const waitingIn = (state: State): string[] =>
  waitingBatches(state).flatMap(({ items }) => items.map((item) => item.id));
const adding = (state: State, fact: Fact) => () => merge(state, [fact]);

const wider = sent(10, comment(1, "Wider"));
const ofWider = { comment: 1, batch: 10 };
const read = [wider, acknowledged(10)] as const;
const done = [...read, answered(20, ofWider, "done")] as const;
const narrower = sent(30, comment(1, "Narrower", { modified: at(5) }));

test("the newest thing that was said decides the status", () => {
  assert.equal(statusIn(after(wider)), "sent");
  assert.equal(statusIn(after(...read)), "read");
  assert.equal(statusIn(after(...done)), "done");
  assert.equal(statusIn(after(...done, narrower)), "sent");
  assert.equal(statusIn(after(...done, narrower, acknowledged(30))), "read");
  assert.equal(statusIn(after(wider, narrower, acknowledged(10))), "sent", "the old version");
});

test("a reply that is withdrawn leaves the conversation as it was before", () => {
  const talk = [...done, sent(30, reply(2, 1)), acknowledged(30)];
  assert.equal(statusIn(after(...talk)), "read");
  const back = after(...talk, sent(40, reply(2, 1, withdrawn)), acknowledged(40));
  assert.equal(statusIn(back), "done");
});

test("a log can be read again, whole or in part and in any order", () => {
  const facts = [
    sent(10, comment(1, "Wider"), comment(3, "Slow")),
    acknowledged(10),
    answered(20, ofWider, "done"),
    answered(21, { comment: 3, batch: 10 }, "in-progress"),
    narrower,
  ];
  const all = after(...facts);
  assert.equal(merge(all, facts), all);
  const ofThird = [
    sent(10, comment(3, "Slow")),
    acknowledged(10),
    answered(21, { comment: 3, batch: 10 }, "in-progress"),
  ];
  assert.equal(merge(all, ofThird), all);
  const both = merge(after(...ofThird), facts);
  assert.deepEqual([statusIn(both), statusIn(both, 3)], ["sent", "in-progress"]);
});

test("an answer from a copy of the log closes nothing that was said since", () => {
  for (const minute of [20, 40]) {
    const elsewhere = [...read, answered(minute, ofWider, "done")];
    assert.equal(statusIn(merge(after(...read, narrower), elsewhere)), "sent");
    const again = after(...read, narrower, acknowledged(30));
    assert.equal(statusIn(merge(again, elsewhere)), "read");
    const back = after(...read, sent(30, comment(1, "Wider", withdrawn)));
    assert.equal(statusIn(merge(back, elsewhere)), "withdrawn");
  }
  const late = [...read, answered(15, ofWider, "in-progress"), answered(20, ofWider, "done")];
  assert.equal(statusIn(merge(after(...done), late)), "done");
});

test("an older version never wins, whichever batch brings it", () => {
  const again = after(wider, narrower, sent(40, comment(1, "Wider")));
  assert.equal(threadIn(again).comment.body[0], threadIn(after(narrower)).comment.body[0]);
  assert.equal(statusIn(after(...done, sent(40, comment(1, "Wider")))), "done");
});

test("what is missing from a batch still waits when the rest of it comes", () => {
  const some = after(...read);
  assert.deepEqual(waitingIn(some), []);
  const whole = merge(some, [sent(10, comment(1, "Wider"), comment(3, "Slow"))]);
  assert.deepEqual(waitingIn(whole), [id(3)]);
  assert.deepEqual(waitingIn(merge(whole, [acknowledged(10)])), []);
});

test("a reply cannot begin a conversation, but may come before its comment in a batch", () => {
  assert.throws(adding(emptyState, sent(10, reply(2, 1))), { reason: "comment-unknown" });
  assert.deepEqual(waitingIn(after(sent(10, reply(2, 1), comment(1, "Wider")))), [id(1), id(2)]);
});

test("an answer cannot hide what the agent has not read", () => {
  const unread = { reason: "batch-not-acknowledged" };
  assert.throws(() => batchToAnswer(after(wider), id(1)), unread);
  assert.throws(() => batchToAnswer(after(...read, narrower), id(1)), unread);
  assert.equal(batchToAnswer(after(...read, narrower, acknowledged(30)), id(1)), id(30));
  const back = after(...read, sent(30, comment(1, "Wider", withdrawn)), acknowledged(30));
  assert.throws(() => batchToAnswer(back, id(1)), { reason: "comment-withdrawn" });
});

test("a receipt or an answer for an unknown batch is refused", () => {
  assert.throws(adding(after(wider), acknowledged(77)), { reason: "batch-unknown" });
  const unknown = { comment: 1, batch: 77 };
  assert.throws(adding(after(wider), answered(20, unknown, "done")), { reason: "batch-unknown" });
});

test("a page has its newest callouts, and those of another page stay", () => {
  const wordsOn = (state: State, where: string): string[] =>
    (state.explained.get(where)?.callouts ?? []).map((one) => readCallout(one).words);
  const other = "https://example.org/bays";
  const facts = [explained(1, page, "Old"), explained(2, other, "Bay"), explained(3, page, "New")];
  const all = after(...facts);
  assert.deepEqual([wordsOn(all, page), wordsOn(all, other)], [["New"], ["Bay"]]);
  assert.deepEqual(wordsOn(after(...facts.toReversed()), page), ["New"], "an older one came later");
  assert.equal(merge(all, facts), all);
  assert.equal(all.latest, at(3));
  assert.deepEqual(wordsOn(merge(all, [explained(4, `${page}#bays`)]), page), []);
});

test("a question and a refusal have words", () => {
  for (const status of ["question", "declined"] as const) {
    assert.throws(adding(after(...read), answered(20, ofWider, status, " ")), {
      reason: "no-words",
    });
  }
});

test("words in any part of a question or a refusal are enough, and no part at all is none", () => {
  const blank = { type: "TextualBody", purpose: "replying", value: " " } as const;
  for (const status of ["question", "declined"] as const) {
    const fact = answered(20, ofWider, status);
    assert.ok(fact.type === "answered");
    const saying = (body: (typeof fact.answer)["body"]): Fact =>
      ({ ...fact, answer: { ...fact.answer, body } }) as Fact;
    assert.throws(adding(after(...read), saying([])), { reason: "no-words" });
    const both = saying([blank, ...fact.answer.body]);
    assert.equal(statusIn(after(...read, both)), status);
  }
});

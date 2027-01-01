import assert from "node:assert/strict";
import test from "node:test";

import { readCallout } from "./callout.ts";
import {
  acknowledged,
  at,
  calloutsReplaced,
  comment,
  id,
  page,
  replied,
  reply,
  sent,
  withdrawn,
} from "./fixtures/conversation.ts";
import type { LogEvent } from "./generated/feedback-log.ts";
import { batchToReplyTo, commentThreads, emptyState, merge, type State, statusOf } from "./log.ts";
import { waitingBatches } from "./query.ts";

const after = (...events: LogEvent[]): State => merge(emptyState, events);
const threadIn = (state: State, number = 1) =>
  commentThreads(state).find(({ comment: one }) => one.id === id(number)) ??
  assert.fail(`There is no comment ${number}.`);
const statusIn = (state: State, number?: number) => statusOf(threadIn(state, number));
const waitingIn = (state: State): string[] =>
  waitingBatches(state).flatMap(({ items }) => items.map((item) => item.id));
const adding = (state: State, event: LogEvent) => () => merge(state, [event]);

const wider = sent(10, comment(1, "Wider"));
const ofWider = { comment: 1, batch: 10 };
const read = [wider, acknowledged(10)] as const;
const done = [...read, replied(20, ofWider, "done")] as const;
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
  const events = [
    sent(10, comment(1, "Wider"), comment(3, "Slow")),
    acknowledged(10),
    replied(20, ofWider, "done"),
    replied(21, { comment: 3, batch: 10 }, "in-progress"),
    narrower,
  ];
  const all = after(...events);
  assert.equal(merge(all, events), all);
  const ofThird = [
    sent(10, comment(3, "Slow")),
    acknowledged(10),
    replied(21, { comment: 3, batch: 10 }, "in-progress"),
  ];
  assert.equal(merge(all, ofThird), all);
  const both = merge(after(...ofThird), events);
  assert.deepEqual([statusIn(both), statusIn(both, 3)], ["sent", "in-progress"]);
});

test("an answer from a copy of the log closes nothing that was said since", () => {
  for (const minute of [20, 40]) {
    const elsewhere = [...read, replied(minute, ofWider, "done")];
    assert.equal(statusIn(merge(after(...read, narrower), elsewhere)), "sent");
    const again = after(...read, narrower, acknowledged(30));
    assert.equal(statusIn(merge(again, elsewhere)), "read");
    const back = after(...read, sent(30, comment(1, "Wider", withdrawn)));
    assert.equal(statusIn(merge(back, elsewhere)), "withdrawn");
  }
  const late = [...read, replied(15, ofWider, "in-progress"), replied(20, ofWider, "done")];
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
  const unacknowledged = { reason: "batch-not-acknowledged" };
  assert.throws(() => batchToReplyTo(after(wider), id(1)), unacknowledged);
  assert.throws(() => batchToReplyTo(after(...read, narrower), id(1)), unacknowledged);
  assert.equal(batchToReplyTo(after(...read, narrower, acknowledged(30)), id(1)), id(30));
  const back = after(...read, sent(30, comment(1, "Wider", withdrawn)), acknowledged(30));
  assert.throws(() => batchToReplyTo(back, id(1)), { reason: "comment-withdrawn" });
});

test("a receipt or an answer for an unknown batch is refused", () => {
  assert.throws(adding(after(wider), acknowledged(77)), { reason: "batch-unknown" });
  const unknown = { comment: 1, batch: 77 };
  assert.throws(adding(after(wider), replied(20, unknown, "done")), { reason: "batch-unknown" });
});

test("a page has its newest callouts, and those of another page stay", () => {
  const wordsOn = (state: State, where: string): string[] =>
    (state.calloutsByPage.get(where)?.callouts ?? []).map((one) => readCallout(one).text);
  const other = "https://example.org/bays";
  const events = [
    calloutsReplaced(1, page, "Old"),
    calloutsReplaced(2, other, "Bay"),
    calloutsReplaced(3, page, "New"),
  ];
  const all = after(...events);
  assert.deepEqual([wordsOn(all, page), wordsOn(all, other)], [["New"], ["Bay"]]);
  assert.deepEqual(
    wordsOn(after(...events.toReversed()), page),
    ["New"],
    "an older one came later",
  );
  assert.equal(merge(all, events), all);
  assert.equal(all.latest, at(3));
  assert.deepEqual(wordsOn(merge(all, [calloutsReplaced(4, `${page}#bays`)]), page), []);
});

test("a question and a refusal have words", () => {
  for (const status of ["question", "declined"] as const) {
    assert.throws(adding(after(...read), replied(20, ofWider, status, " ")), {
      reason: "no-words",
    });
  }
});

test("words in any part of a question or a refusal are enough, and no part at all is none", () => {
  const blank = { type: "TextualBody", purpose: "replying", value: " " } as const;
  for (const status of ["question", "declined"] as const) {
    const event = replied(20, ofWider, status);
    assert.ok(event.type === "replied");
    const saying = (body: (typeof event.reply)["body"]): LogEvent =>
      ({ ...event, reply: { ...event.reply, body } }) as LogEvent;
    assert.throws(adding(after(...read), saying([])), { reason: "no-words" });
    const both = saying([blank, ...event.reply.body]);
    assert.equal(statusIn(after(...read, both)), status);
  }
});

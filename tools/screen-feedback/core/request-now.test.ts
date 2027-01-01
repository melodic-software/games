import assert from "node:assert/strict";
import test from "node:test";

import type { Item, Some } from "./annotation.ts";
import {
  acknowledged,
  at,
  cards,
  comment,
  id,
  page,
  replied,
  reply,
  requested,
  requestWithdrawn,
  response,
  sent,
  withdrawn,
} from "./fixtures/conversation.ts";
import type { LogEvent } from "./generated/feedback-log.ts";
import { batchToReplyTo, emptyState, merge, type State } from "./log.ts";
import { waitingBatches } from "./query.ts";
import { requestOn, requestsNow, requestsOpenOn, requestsOverOn } from "./request-now.ts";
import type { AnswerToRequest } from "./response.ts";

const after = (...events: LogEvent[]): State => merge(emptyState, events);
const asked = requested(1);
const chosen = (answer: string): AnswerToRequest => ({ question: "layout", answer });
const tuned = (value: string, to: number): AnswerToRequest => ({
  tuned: [{ value, from: 12, to }],
});
const nowIn = (state: State) => requestsNow(state)[0] ?? assert.fail("Nothing was requested.");
const answersAfter = (...batches: Some<Item>[]): readonly AnswerToRequest[] =>
  nowIn(after(asked, ...batches.map((items, index) => sent(10 + index, ...items)))).answers;

test("the newest request on a page takes the place of the one before, and both stay", () => {
  const other = "https://example.org/bays";
  const events = [asked, requested(2, "bays-1", other), requested(3, "cards-2", `${page}#top`)];
  for (const order of [events, events.toReversed()]) {
    const state = after(...order);
    assert.equal(requestOn(state, page)?.request.id, id(3));
    assert.equal(requestOn(state, other)?.request.id, id(2));
    assert.equal(requestOn(state, "https://example.org/none"), undefined);
    assert.deepEqual(
      requestsNow(state).map((one) => [one.request["sf:request"].id, one.page, one.isReplaced]),
      [
        [cards.id, page, true],
        ["bays-1", other, false],
        ["cards-2", page, false],
      ],
    );
  }
});

test("the request of an agent takes the place of its own one only", () => {
  const events = [
    asked,
    requested(2, "cards-2", page, "Planner"),
    requested(3, "cards-3", page, "Painter"),
    requested(4, "cards-4", page, "Planner"),
  ];
  for (const order of [events, events.toReversed()]) {
    const state = after(...order);
    assert.deepEqual(
      requestsOpenOn(state, page).map(({ agent, request }) => [agent, request.id]),
      [
        [undefined, id(1)],
        ["Painter", id(3)],
        ["Planner", id(4)],
      ],
    );
    assert.equal(requestOn(state, page)?.request.id, id(1));
    assert.equal(requestOn(state, page, "Planner")?.request.id, id(4));
    assert.deepEqual(
      requestsOverOn(state, page).map((one) => one.request.id),
      [id(2)],
    );
  }
});

test("a withdrawn request leaves its page, and neither it nor the one before comes back", () => {
  const events = [asked, requested(2, "cards-2"), requestWithdrawn(3, 2)];
  const state = after(...events);
  assert.equal(requestOn(state, page), undefined);
  assert.deepEqual(
    requestsOverOn(state, page).map((one) => [one.isReplaced, one.isWithdrawn]),
    [
      [true, false],
      [false, true],
    ],
  );
  assert.equal(merge(state, [...events, requestWithdrawn(4, 2)]), state);
  assert.throws(() => batchToReplyTo(merge(state, [sent(10, reply(5, 2))]), id(2)), {
    reason: "request-withdrawn",
  });
  assert.equal(requestOn(merge(state, [requested(5, "cards-3")]), page)?.request.id, id(5));
  assert.throws(() => after(requestWithdrawn(3, 2)), { reason: "comment-unknown" });
  assert.throws(() => after(sent(10, comment(2, "Wider")), requestWithdrawn(11, 2)), {
    reason: "comment-unknown",
  });
});

test("for each question and each value the answer of the newest response wins", () => {
  const both = { tuned: ["gap", "size"].map((value) => ({ value, from: 12, to: 14 })) };
  const [first, second] = [
    response(2, 1, [chosen("table"), { question: "why", text: "Dense" }, both as AnswerToRequest]),
    response(3, 1, [chosen("cards"), tuned("gap", 18)]),
  ];
  assert.deepEqual(answersAfter([first], [second]), [
    chosen("cards"),
    { question: "why", text: "Dense" },
    {
      tuned: [
        { value: "gap", from: 12, to: 18 },
        { value: "size", from: 12, to: 14 },
      ],
    },
  ]);
});

test("to skip a question or a value takes the place of its answer, and the other way round", () => {
  const skipped: AnswerToRequest[] = [
    { question: "layout", isSkipped: true },
    { value: "gap", isSkipped: true },
  ];
  const given = [chosen("cards"), tuned("gap", 18)];
  assert.deepEqual(answersAfter([response(2, 1, given)], [response(3, 1, skipped)]), skipped);
  assert.deepEqual(answersAfter([response(2, 1, skipped)], [response(3, 1, given)]), given);
});

test("a withdrawn response counts for nothing, and the person can send again", () => {
  const first = response(2, 1, [chosen("table")]);
  const second = response(3, 1, [chosen("cards")], { isFinished: true });
  const back = { ...second, ...withdrawn };
  const state = after(asked, sent(10, first), sent(11, second), sent(12, back));
  assert.deepEqual([nowIn(state).answers, nowIn(state).isFinished], [[chosen("table")], false]);
  const again = sent(13, response(4, 1, [chosen("board")], { isFinished: true }));
  const next = merge(state, [again]);
  assert.deepEqual([nowIn(next).answers, nowIn(next).isFinished], [[chosen("board")], true]);
});

test("the newest response says whether the person is through", () => {
  const through = sent(10, response(2, 1, [], { isFinished: true }));
  assert.equal(nowIn(after(asked)).isFinished, false);
  assert.equal(nowIn(after(asked, through)).isFinished, true);
  const more = sent(11, response(3, 1, [chosen("cards")]));
  assert.equal(nowIn(after(asked, through, more)).isFinished, false);
});

test("a newer version of a response wins, whichever batch brings it first", () => {
  const older = sent(10, response(2, 1, [chosen("table")]));
  const newer = sent(20, response(2, 1, [chosen("cards")], { modified: at(15) }));
  for (const events of [
    [asked, older, newer],
    [asked, newer, older],
  ]) {
    assert.deepEqual(nowIn(after(...events)).answers, [chosen("cards")]);
  }
});

test("events that are read in twice, in part or in another order give the same state", () => {
  const events = [
    asked,
    sent(10, reply(2, 1)),
    acknowledged(10),
    replied(11, { comment: 1, batch: 10 }, "done"),
    requested(12, "cards-2"),
    sent(20, comment(5, "Here"), response(3, 1, [chosen("table")])),
    sent(30, response(4, 1, [chosen("cards")])),
    sent(40, { ...response(4, 1, [chosen("cards")]), ...withdrawn }),
  ];
  const all = after(...events);
  assert.equal(merge(all, events), all);
  assert.equal(merge(all, events.slice(0, 6)), all);
  assert.deepEqual(merge(after(...events.slice(0, 4)), events), all);
  const [begin, question, read, done, next, first, second, back] = events as Some<LogEvent> &
    LogEvent[];
  const otherwise = [next, begin, back, second, first, question, done, read] as LogEvent[];
  assert.deepEqual(after(...otherwise), all);
});

test("a response or a question needs a request that is known", () => {
  const unknown = { reason: "comment-unknown", about: id(1) };
  for (const item of [reply(2, 1), response(2, 1, [chosen("cards")])]) {
    assert.throws(() => after(sent(10, item)), unknown);
  }
  const toComment = [sent(10, comment(1, "Wider")), sent(11, response(2, 1, [chosen("cards")]))];
  assert.throws(() => after(...toComment), unknown, "a comment is no request");
});

test("a receipt covers what its batch brought about a request", () => {
  const items: Some<Item> = [comment(5, "Here"), response(2, 1, [chosen("cards")]), reply(3, 1)];
  const state = after(asked, sent(10, ...items));
  assert.deepEqual(
    waitingBatches(state).map((batch) => new Set(batch.items.map((item) => item.id))),
    [new Set([id(5), id(2), id(3)])],
  );
  assert.throws(() => batchToReplyTo(state, id(1)), { reason: "batch-not-acknowledged" });
  const read = merge(state, [acknowledged(10)]);
  assert.deepEqual(waitingBatches(read), []);
  assert.equal(batchToReplyTo(read, id(1)), id(10));
  assert.throws(() => batchToReplyTo(after(asked), id(1)), { reason: "nothing-said" });
});

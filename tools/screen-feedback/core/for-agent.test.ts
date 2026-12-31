import assert from "node:assert/strict";
import { test } from "node:test";

import {
  acknowledged,
  answered,
  cards,
  comment,
  id,
  numbered,
  page,
  reply,
  requested,
  response,
  sent,
  target,
  withdrawn,
} from "./fixtures/conversation.ts";
import { forAgent } from "./for-agent.ts";
import type { Fact } from "./generated/feedback-log.ts";
import { emptyState, merge } from "./log.ts";
import { waitingBatches } from "./query.ts";
import type { AnswerToRequest } from "./response.ts";

const tell = (...facts: Fact[]) =>
  forAgent({ facts, numberedComments: numbered(21, 22, 23, 24), places: {} }, () => undefined);
const waitingIn = (...facts: Fact[]) =>
  tell(...facts).batches(waitingBatches(merge(emptyState, facts)));

const asked = requested(1);
const layout: AnswerToRequest = { ask: "layout", answer: "cards", comments: [id(24)] };
const gap: AnswerToRequest = { tuned: [{ value: "gap", from: 12, to: 18 }] };
const finished = response(2, 1, [layout, gap], { isFinished: true });

test("the agent reads the answers beside the comments of the same batch", () => {
  const [batch, ...others] = waitingIn(asked, sent(10, comment(24, "This row"), finished));
  assert.deepEqual(others, []);
  assert.deepEqual(
    batch?.comments.map((one) => [one.comment, "words" in one && one.words]),
    [["c4", "This row"]],
  );
  assert.deepEqual(batch?.responses, [
    {
      request: "cards-1",
      isFinished: true,
      answers: [{ ask: "layout", answer: "cards", comments: ["c4"] }, gap],
    },
  ]);
});

test("only what is new is told", () => {
  const news = response(3, 1, [{ ask: "layout", isSkipped: true }]);
  const facts = [asked, sent(10, finished), acknowledged(10), sent(11, news)];
  assert.deepEqual(waitingIn(...facts), [
    {
      id: id(11),
      comments: [],
      responses: [
        { request: "cards-1", isFinished: false, answers: [{ ask: "layout", isSkipped: true }] },
      ],
    },
  ]);
});

test("a withdrawn response says only that", () => {
  const facts = [
    asked,
    sent(10, finished),
    acknowledged(10),
    sent(11, { ...finished, ...withdrawn }),
  ];
  assert.deepEqual(waitingIn(...facts)[0]?.responses, [{ request: "cards-1", withdrawn: true }]);
});

test("a question names the request, and its step when it has one", () => {
  const facts = [asked, sent(10, reply(2, 1, { "sf:step": "layout" }), reply(3, 1))];
  const question = { request: "cards-1", question: "Which one?" };
  assert.deepEqual(waitingIn(...facts), [
    { id: id(10), comments: [], responses: [{ ...question, step: "layout" }, question] },
  ]);
  const back = [...facts, acknowledged(10), sent(11, reply(3, 1, withdrawn))];
  assert.deepEqual(waitingIn(...back)[0]?.responses, [{ ...question, withdrawn: true }]);
});

test("the agent sees each request with the answers that count now", () => {
  const later = response(3, 1, [{ ask: "layout", answer: "board" }]);
  const facts = [
    asked,
    sent(10, comment(24, "This row"), finished),
    sent(11, later),
    requested(12, "cards-2"),
  ];
  const { title } = cards;
  assert.deepEqual(tell(...facts).requests(), [
    {
      id: "cards-1",
      page,
      title,
      isReplaced: true,
      isFinished: false,
      answers: [{ ask: "layout", answer: "board" }, gap],
    },
    { id: "cards-2", page, title, isFinished: false, answers: [] },
  ]);
});

test("the agent calls the newest request by its own id", () => {
  const { idOf, keyOf } = tell(asked, requested(2), requested(3, "bays-1"));
  assert.deepEqual([idOf("cards-1"), idOf("bays-1"), idOf("c1")], [id(2), id(3), id(21)]);
  assert.deepEqual([keyOf(id(1)), keyOf(id(21))], ["cards-1", "c1"]);
});

test("a request is no comment", () => {
  const facts = [asked, sent(10, reply(2, 1), comment(21, "Wider")), acknowledged(10)];
  const told = tell(...facts);
  const keys = (all: readonly { readonly comment: string | undefined }[]) =>
    all.map((one) => one.comment);
  assert.deepEqual(keys(told.comments()), ["c1"]);
  assert.deepEqual(keys(told.unfinished()), ["c1"]);
  assert.deepEqual(told.commentsOf(id(10)), ["c1"]);
  assert.equal(told.comment("cards-1"), undefined);
});

test("a log without a request is told as before", () => {
  const talk = [
    sent(10, comment(21, "Wider"), comment(22, "Slow")),
    acknowledged(10),
    answered(11, { comment: 21, batch: 10 }, "done"),
    sent(12, reply(5, 21)),
  ];
  const batch = waitingIn(...talk)[0] ?? assert.fail();
  assert.deepEqual(Object.keys(batch), ["id", "comments"]);
  assert.deepEqual(batch.comments, [
    {
      comment: "c1",
      number: 1,
      page,
      status: "sent",
      words: "Wider",
      about: "the whole page",
      reply: "Which one?",
    },
  ]);
  const [before, beside] = [tell(...talk), tell(...talk, asked)];
  assert.deepEqual(before.requests(), []);
  assert.deepEqual(before.comments(), beside.comments());
  assert.deepEqual(before.unfinished(), beside.unfinished());
});

test("an agent on this computer gets the address with its values", () => {
  const source = "http://localhost/find?q=marzipan";
  const about = comment(1, "Wider", { target: [{ ...target(31), source }] });
  const told = forAgent(
    { facts: [sent(1, about)], numberedComments: numbered(1), places: {} },
    () => undefined,
  );
  assert.equal(told.comment(told.keyOf(id(1)))?.target[0]?.source, source);
});

import assert from "node:assert/strict";
import { test } from "node:test";

import {
  acknowledged,
  cards,
  comment,
  id,
  numbered,
  page,
  replied,
  reply,
  requested,
  response,
  sent,
  target,
  withdrawn,
} from "../../core/fixtures/conversation.ts";
import type { LogEvent } from "../../core/generated/feedback-log.ts";
import { emptyState, merge } from "../../core/log.ts";
import { waitingBatches } from "../../core/query.ts";
import { Refused } from "../../core/refused.ts";
import type { AnswerToRequest } from "../../core/response.ts";
import { explain } from "./explain.ts";
import { forAgent } from "./for-agent.ts";
import { nextOf } from "./hints.ts";

const tell = (...events: LogEvent[]) =>
  forAgent({ events, numberedComments: numbered(21, 22, 23, 24), places: {} }, () => undefined);
const waitingIn = (...events: LogEvent[]) =>
  tell(...events).batches(waitingBatches(merge(emptyState, events)));

const asked = requested(1);
const layout: AnswerToRequest = { question: "layout", answer: "cards", comments: [id(24)] };
const gap: AnswerToRequest = { tuned: [{ value: "gap", from: 12, to: 18 }] };
const finished = response(2, 1, [layout, gap], { isFinished: true });

test("the agent reads the answers beside the comments of the same batch", () => {
  const [batch, ...others] = waitingIn(asked, sent(10, comment(24, "This row"), finished));
  assert.deepEqual(others, []);
  assert.deepEqual(
    batch?.comments.map((one) => [one.comment, "text" in one && one.text]),
    [["c4", "This row"]],
  );
  assert.deepEqual(batch?.responses, [
    {
      request: "cards-1",
      isFinished: true,
      answers: [{ question: "layout", answer: "cards", comments: ["c4"] }, gap],
    },
  ]);
});

test("only what is new is told", () => {
  const news = response(3, 1, [{ question: "layout", isSkipped: true }]);
  const events = [asked, sent(10, finished), acknowledged(10), sent(11, news)];
  assert.deepEqual(waitingIn(...events), [
    {
      id: id(11),
      comments: [],
      responses: [
        {
          request: "cards-1",
          isFinished: false,
          answers: [{ question: "layout", isSkipped: true }],
        },
      ],
    },
  ]);
});

test("a withdrawn response says only that", () => {
  const events = [
    asked,
    sent(10, finished),
    acknowledged(10),
    sent(11, { ...finished, ...withdrawn }),
  ];
  assert.deepEqual(waitingIn(...events)[0]?.responses, [{ request: "cards-1", withdrawn: true }]);
});

test("a question names the request, and its step when it has one", () => {
  const events = [asked, sent(10, reply(2, 1, { "sf:step": "layout" }), reply(3, 1))];
  const question = { request: "cards-1", question: "Which one?" };
  assert.deepEqual(waitingIn(...events), [
    { id: id(10), comments: [], responses: [{ ...question, step: "layout" }, question] },
  ]);
  const back = [...events, acknowledged(10), sent(11, reply(3, 1, withdrawn))];
  assert.deepEqual(waitingIn(...back)[0]?.responses, [{ ...question, withdrawn: true }]);
});

test("the agent sees each request with the answers that count now", () => {
  const later = response(3, 1, [{ question: "layout", answer: "board" }]);
  const events = [
    asked,
    sent(10, comment(24, "This row"), finished),
    sent(11, later),
    requested(12, "cards-2"),
  ];
  const { title } = cards;
  assert.deepEqual(tell(...events).requests(), [
    {
      id: "cards-1",
      page,
      title,
      isReplaced: true,
      isFinished: false,
      answers: [{ question: "layout", answer: "board" }, gap],
    },
    { id: "cards-2", page, title, isFinished: false, answers: [] },
  ]);
});

test("the agent calls the newest request by its own id", () => {
  const { idOf, keyOf } = tell(asked, requested(2), requested(3, "bays-1"));
  assert.deepEqual([idOf("cards-1"), idOf("bays-1"), idOf("c1")], [id(2), id(3), id(21)]);
  assert.deepEqual([keyOf(id(1)), keyOf(id(21))], ["cards-1", "c1"]);
});

test("each agent calls its own request by its id, and finds only its own work", () => {
  const events = [
    requested(1, "cards-1", page, "Planner"),
    requested(2, "cards-1", page, "Painter"),
    sent(10, reply(3, 1)),
    acknowledged(10, "Planner"),
    sent(11, comment(21, "Wider")),
    acknowledged(11, "Painter"),
  ];
  const as = (agent?: string) =>
    forAgent({ events, numberedComments: numbered(21), places: {} }, () => undefined, agent);
  assert.deepEqual(
    ["Planner", "Painter"].map((agent) => as(agent).idOf("cards-1")),
    [id(1), id(2)],
  );
  const own = as("Planner").request("cards-1");
  assert.ok(own);
  assert.equal(own.agent, "Planner");
  const workOf = (agent?: string) =>
    as(agent)
      .unfinished()
      .map((one) => ("request" in one ? one.request : one.comment));
  assert.deepEqual([workOf("Planner"), workOf("Painter"), workOf()], [["cards-1"], ["c1"], []]);
  assert.deepEqual(nextOf(as("Painter")), ["reply", "c1", "in-progress"]);
});

test("a request is no comment", () => {
  const events = [asked, sent(10, reply(2, 1), comment(21, "Wider")), acknowledged(10)];
  const told = tell(...events);
  assert.deepEqual(
    told.comments().map((one) => one.comment),
    ["c1"],
  );
  assert.deepEqual(told.commentsOf(id(10)), ["c1"]);
  assert.equal(told.comment("cards-1"), undefined);
});

test("an agent that comes later finds a question that waits for its answer", () => {
  const question = reply(2, 1, { "sf:step": "layout" });
  const events = [asked, sent(10, question), acknowledged(10)];
  const open = { request: "cards-1", step: "layout", question: "Which one?" };
  assert.deepEqual(tell(...events).unfinished(), [{ ...open, status: "read" }]);
  const begun = [...events, replied(11, { comment: 1, batch: 10 }, "in-progress")];
  assert.deepEqual(tell(...begun).unfinished(), [{ ...open, status: "in-progress" }]);
  for (const isOver of [
    [replied(12, { comment: 1, batch: 10 }, "done")],
    [sent(12, { ...question, ...withdrawn }), acknowledged(12)],
  ]) {
    assert.deepEqual(tell(...events, ...isOver).unfinished(), []);
  }
  assert.deepEqual(tell(asked, sent(10, finished), acknowledged(10)).unfinished(), []);
});

test("everything said about a request stands under its id", () => {
  const events = [
    asked,
    sent(10, reply(3, 1)),
    acknowledged(10),
    replied(11, { comment: 1, batch: 10 }, "done", "The first."),
    sent(12, finished),
  ];
  const { messages, ...now } = tell(...events).request("cards-1") || assert.fail();
  assert.deepEqual(now, tell(...events).requests()[0]);
  assert.deepEqual(
    messages.map((one) => ("text" in one ? one.text : "question" in one || "answers" in one)),
    [true, "The first.", true],
  );
  assert.equal(tell(...events).request("c1"), undefined);
});

test("a person can approve with a comment, and request changes with one", () => {
  const signOff = { ...cards, id: "start-screen-2" };
  const events = [requested(1, signOff.id)];
  const approval: AnswerToRequest = {
    question: "sign-off",
    answer: "approve",
    text: "The title can still grow.",
    comments: [id(24)],
  };
  const changes: AnswerToRequest = {
    question: "sign-off",
    answer: "request-changes",
    text: "The button is too pale.",
  };
  for (const answer of [approval, changes]) {
    const said = sent(10, comment(24, "Here"), response(2, 1, [answer], { isFinished: true }));
    const [batch] = waitingIn(...events, said);
    assert.deepEqual(batch?.responses, [
      {
        request: signOff.id,
        isFinished: true,
        answers: [{ ...answer, ...(answer.comments && { comments: ["c4"] }) }],
      },
    ]);
  }
});

test("a log without a request is told as before", () => {
  const talk = [
    sent(10, comment(21, "Wider"), comment(22, "Slow")),
    acknowledged(10),
    replied(11, { comment: 21, batch: 10 }, "done"),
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
      text: "Wider",
      about: "the whole page",
      reply: "Which one?",
    },
  ]);
  const [before, beside] = [tell(...talk), tell(...talk, asked)];
  assert.deepEqual(before.requests(), []);
  assert.deepEqual(before.comments(), beside.comments());
  assert.deepEqual(before.unfinished(), beside.unfinished());
});

test("an agent on this computer gets the URL with its values", () => {
  const source = "http://localhost/find?q=marzipan";
  const about = comment(1, "Wider", { target: [{ ...target(31), source }] });
  const told = forAgent(
    { events: [sent(1, about)], numberedComments: numbered(1), places: {} },
    () => undefined,
  );
  assert.equal(told.comment(told.keyOf(id(1)))?.target[0]?.source, source);
});

const nextAfter = (...replies: readonly LogEvent[]): readonly string[] => {
  const asked = [sent(10, comment(1, "Wider"), comment(2, "Slower")), acknowledged(10)];
  const read = { events: [...asked, ...replies], numberedComments: numbered(1, 2), places: {} };
  return nextOf(forAgent(read, () => undefined));
};

test("an agent that has only asked back listens for the answer", () => {
  const first = replied(11, { comment: 1, batch: 10 }, "done");
  const second = replied(12, { comment: 2, batch: 10 }, "question", "Which one?");
  assert.deepEqual(nextAfter(first, second), ["listen"]);
});

test("the work that was begun comes before an older comment that was only read", () => {
  const second = replied(11, { comment: 2, batch: 10 }, "in-progress");
  assert.deepEqual(nextAfter(second), ["reply", "c2", "done"]);
});

test("of several marks the one that the person must be asked about is told", () => {
  const about = comment(1, "Wider", { target: [target(31), target(32)] });
  const told = forAgent(
    {
      events: [sent(1, about)],
      numberedComments: numbered(1),
      places: { [id(31)]: "gone", [id(32)]: "unsure" },
    },
    () => undefined,
  );
  assert.match(told.comment("c1")?.place ?? "", /^Its place is not sure/);
});

test("a history with drafts names each comment that has them", () => {
  const refused = new Refused("has-draft", id(1), [id(2), id(3)]);
  const { answer } = explain(refused, (one) => `c${Number(one.slice(-12))}`);
  assert.match(String(answer.refused), /has drafts for c1, c2, c3\./);
});

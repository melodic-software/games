import assert from "node:assert/strict";
import test from "node:test";

import type { AgentSession } from "./contracts.ts";
import { at, comment, id, reply, spot } from "./fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import type { Action, Comment, Reply } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import { emptyState, merge, statusOf } from "./log.ts";
import { memoryStorage } from "./memory-storage.ts";

type Session = Awaited<ReturnType<typeof openWithOneTab>>;
const always = new AbortController().signal;
const now = AbortSignal.abort();
const wordsOf = ({ body }: Comment | Reply): string =>
  body.map((one) => ("value" in one ? one.value : "")).join();

async function sentBatch(
  { person, agent }: Session,
  ...items: (Comment | Reply)[]
): Promise<string> {
  for (const item of items) {
    await person.keep(item);
  }
  await person.send(items.map((item) => item.id));
  return (await heardBatches(agent)).at(-1)?.id ?? assert.fail("Nothing waits.");
}
async function heardBatches(agent: AgentSession) {
  const heard = await agent.listen(now);
  return heard.type === "batches" ? heard.batches : [];
}

test("words that change while they are sent are a change after sending", async () => {
  const session = await openWithOneTab(memoryStorage());
  const { person, agent } = session;
  await person.keep(comment(1, "Wider"));
  await Promise.all([person.send([id(1)]), person.keep(comment(1, "Narrower"))]);
  assert.equal((await agent.read()).unsentCount, 1);
  await person.send([id(1)]);
  const batches = await heardBatches(agent);
  assert.deepEqual(
    batches.map(({ items }) => items.map(wordsOf)),
    [["Narrower"]],
  );
});

test("two windows that send the same comment send it once", async () => {
  const { person, agent } = await openWithOneTab(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await Promise.all([person.send([id(1)]), person.send([id(1)])]);
  assert.equal((await agent.read()).facts.length, 1);
});

test("nothing is sent when one part of it cannot be", async () => {
  const { person, agent } = await openWithOneTab(memoryStorage());
  const long = comment(3, "x".repeat(limits.letters + 1));
  for (const item of [comment(1, "Wider"), comment(2, " "), long, reply(4, 9)]) {
    await person.keep(item);
  }
  await assert.rejects(person.send([id(1), id(2)]), { reason: "nothing-said", about: id(2) });
  await assert.rejects(person.send([id(1), id(3)]), { reason: "too-long", about: id(3) });
  await assert.rejects(person.send([id(1), id(4)]), { reason: "comment-unknown", about: id(9) });
  assert.deepEqual([(await agent.read()).facts.length, (await agent.read()).unsentCount], [0, 4]);
});

test("several answers are stored together or not at all", async () => {
  const session = await openWithOneTab(memoryStorage());
  const { agent } = session;
  await agent.acknowledge(await sentBatch(session, comment(1, "Wider"), comment(2, "Slow")));
  const before = (await agent.read()).facts;
  const done = { comment: id(1), status: "done" } as const;
  await assert.rejects(agent.answer([done, { comment: id(9), status: "done" }]), {
    reason: "comment-unknown",
  });
  assert.equal((await agent.read()).facts, before);
  await agent.answer([done, { comment: id(2), status: "declined", words: "It is not." }]);
  const { threads } = merge(emptyState, (await agent.read()).facts);
  assert.deepEqual([...threads.values()].map(statusOf), ["done", "declined"]);
});

test("the agent never gets unsent words or actions", async () => {
  const session = await openWithOneTab(memoryStorage());
  const { person, agent } = session;
  await agent.acknowledge(await sentBatch(session, comment(1, "Wider")));
  await person.keep(comment(1, "unsent-words"));
  await person.keep(comment(2, "unsent-words"));
  await person.keep(
    reply(3, 1, { body: [{ type: "TextualBody", purpose: "replying", value: "unsent-words" }] }),
  );
  person.note([{ at: at(1), action: "choose", on: spot(31), option: "unsent-words" }]);
  const heard = [await agent.read(), await agent.listen(now)];
  assert.doesNotMatch(JSON.stringify(heard), /unsent-words/);
  assert.equal((await agent.read()).unsentCount, 3);
});

test("a number belongs to one comment for good, on every page", async () => {
  const storage = memoryStorage();
  const { person } = await openWithOneTab(storage);
  await person.keep(comment(1, "Wider"));
  await person.drop(id(1));
  await person.keep(
    comment(2, "Slow", { target: [{ ...spot(31), source: "https://example.org/bays" }] }),
  );
  await person.keep(comment(2, "Slower"));
  assert.deepEqual((await (await openWithOneTab(storage)).agent.read()).numbers, [id(1), id(2)]);
});

test("one agent listens at a time, and hears at once what is sent", async () => {
  const session = await openWithOneTab(memoryStorage());
  const presences: boolean[] = [];
  session.person.open((push) => {
    if (push.type === "presence") {
      presences.push(push.presence.isListening);
    }
  }, always);
  const older = session.agent.listen(always);
  const newer = session.agent.listen(always);
  assert.deepEqual(await older, { type: "replaced" });
  await session.person.keep(comment(1, "Wider"));
  await session.person.send([id(1)]);
  assert.equal((await newer).type, "batches");
  assert.deepEqual(presences, [true, true, false]);
  assert.equal((await heardBatches(session.agent)).length, 1, "it waits until it is acknowledged");
});

const click: Action = { at: at(1), action: "click", on: spot(31) };

test("what the person did stays after a reload, in this tab only", async () => {
  const { openTab, person } = await openWithOneTab(memoryStorage());
  const closing = new AbortController();
  const shown = windowIn(person, closing.signal);
  const other = windowIn(openTab());
  person.note([click]);
  closing.abort();
  person.note([{ at: at(2), action: "open", address: "https://example.org/bays" }]);
  assert.deepEqual(shown().actions, [click], "a window that was closed hears nothing more");
  assert.deepEqual(
    windowIn(person)().actions.map(({ action }) => action),
    ["click", "open"],
  );
  assert.deepEqual(other().actions, []);
});

test("the last actions are kept, and the first one shows whether others were dropped", async () => {
  const { person } = await openWithOneTab(memoryStorage());
  const shown = windowIn(person);
  person.note([{ at: at(0), action: "open", address: "https://example.org/bays" }]);
  for (let count = 1; count < limits.actions; count += 1) {
    person.note([click]);
  }
  assert.equal(shown().actions[0]?.action, "open");
  person.note([click]);
  assert.deepEqual([shown().actions[0], shown().actions.length], [click, limits.actions]);
});

test("the agent knows that an editor is open until its document closes", async () => {
  const { person, agent } = await openWithOneTab(memoryStorage());
  const [before, after] = [new AbortController(), new AbortController()];
  person.openEditor(before.signal);
  assert.equal((await agent.read()).isEditorOpen, true);
  person.openEditor(after.signal);
  before.abort();
  assert.equal((await agent.read()).isEditorOpen, true, "the page was loaded again");
  after.abort();
  assert.equal((await agent.read()).isEditorOpen, false);
  person.openEditor(AbortSignal.abort());
  assert.equal((await agent.read()).isEditorOpen, false);
});

test("a mark from a frame reaches the documents of its own tab", async () => {
  const { openTab, person } = await openWithOneTab(memoryStorage());
  const heard: unknown[] = [];
  for (const [name, tab] of [
    ["own", person],
    ["other", openTab()],
  ] as const) {
    tab.open((push) => push.type === "mark" && heard.push([name, push.made]), always);
  }
  const made = {
    mark: { spot: spot(31) },
    gesture: { isClick: true, isJoining: false },
    box: { x: 1, y: 2, width: 3, height: 4 },
  };
  person.passMark(made);
  assert.deepEqual(heard, [["own", made]]);
});

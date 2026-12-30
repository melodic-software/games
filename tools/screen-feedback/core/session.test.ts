import assert from "node:assert/strict";
import test from "node:test";

import type { AgentSession } from "./contracts.ts";
import { comment, id, reply, spot } from "./fixtures/conversation.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import { emptyState, merge, statusOf } from "./log.ts";
import { memoryStorage } from "./memory-storage.ts";
import { openSession } from "./session.ts";

type Session = Awaited<ReturnType<typeof openSession>>;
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
  const session = await openSession(memoryStorage());
  const { person, agent } = session;
  await person.keep(comment(1, "Wider"));
  await Promise.all([person.send([id(1)]), person.keep(comment(1, "Narrower"))]);
  assert.equal(agent.read().unsentCount, 1);
  await person.send([id(1)]);
  const batches = await heardBatches(agent);
  assert.deepEqual(
    batches.map(({ items }) => items.map(wordsOf)),
    [["Narrower"]],
  );
});

test("two windows that send the same comment send it once", async () => {
  const { person, agent } = await openSession(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await Promise.all([person.send([id(1)]), person.send([id(1)])]);
  assert.equal(agent.read().facts.length, 1);
});

test("nothing is sent when one part of it cannot be", async () => {
  const { person, agent } = await openSession(memoryStorage());
  const long = comment(3, "x".repeat(limits.letters + 1));
  for (const item of [comment(1, "Wider"), comment(2, " "), long, reply(4, 9)]) {
    await person.keep(item);
  }
  await assert.rejects(person.send([id(1), id(2)]), { reason: "nothing-said", about: id(2) });
  await assert.rejects(person.send([id(1), id(3)]), { reason: "too-long", about: id(3) });
  await assert.rejects(person.send([id(1), id(4)]), { reason: "comment-unknown", about: id(9) });
  assert.deepEqual([agent.read().facts.length, agent.read().unsentCount], [0, 4]);
});

test("several answers are stored together or not at all", async () => {
  const session = await openSession(memoryStorage());
  const { agent } = session;
  await agent.acknowledge(await sentBatch(session, comment(1, "Wider"), comment(2, "Slow")));
  const before = agent.read().facts;
  const done = { comment: id(1), status: "done" } as const;
  await assert.rejects(agent.answer([done, { comment: id(9), status: "done" }]), {
    reason: "comment-unknown",
  });
  assert.equal(agent.read().facts, before);
  await agent.answer([done, { comment: id(2), status: "declined", words: "It is not." }]);
  const { threads } = merge(emptyState, agent.read().facts);
  assert.deepEqual([...threads.values()].map(statusOf), ["done", "declined"]);
});

test("the agent never gets unsent words", async () => {
  const session = await openSession(memoryStorage());
  const { person, agent } = session;
  await agent.acknowledge(await sentBatch(session, comment(1, "Wider")));
  await person.keep(comment(1, "unsent-words"));
  await person.keep(comment(2, "unsent-words"));
  await person.keep(
    reply(3, 1, { body: [{ type: "TextualBody", purpose: "replying", value: "unsent-words" }] }),
  );
  const heard = [agent.read(), await agent.listen(now)];
  assert.doesNotMatch(JSON.stringify(heard), /unsent-words/);
  assert.equal(agent.read().unsentCount, 3);
});

test("a number belongs to one comment for good, on every page", async () => {
  const storage = memoryStorage();
  const { person } = await openSession(storage);
  await person.keep(comment(1, "Wider"));
  await person.drop(id(1));
  await person.keep(
    comment(2, "Slow", { target: [{ ...spot(31), source: "https://example.org/bays" }] }),
  );
  await person.keep(comment(2, "Slower"));
  assert.deepEqual((await openSession(storage)).agent.read().numbers, [id(1), id(2)]);
});

test("one agent listens at a time, and hears at once what is sent", async () => {
  const session = await openSession(memoryStorage());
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

test("a window that was closed hears nothing more", async () => {
  const { person } = await openSession(memoryStorage());
  const closing = new AbortController();
  person.open(() => assert.fail("It was told something."), closing.signal);
  closing.abort();
  await person.keep(comment(1, "Wider"));
});

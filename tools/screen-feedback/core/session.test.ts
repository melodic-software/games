import assert from "node:assert/strict";
import { Readable } from "node:stream";
import test from "node:test";

import type { AgentSession } from "./contracts.ts";
import { newAttachment, withAttachment } from "./files.ts";
import { comment, id, numbered, reply, sent, target, withdrawn } from "./fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "./fixtures/window.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { limits } from "./limits.ts";
import { emptyState, merge, statusOf } from "./log.ts";
import { memoryStorage } from "./memory-storage.ts";
import { namesOf } from "./names.ts";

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

test("a new start keeps the files of what is sent and of what is not, and no others", async () => {
  const storage = memoryStorage();
  const withFile = (number: number): Comment => {
    const file = newAttachment(id(number + 10), { name: "a.txt", type: "text/plain" });
    return withAttachment(comment(number, "See the file"), file);
  };
  const { person } = await openWithOneTab(storage);
  for (const file of [11, 12, 13].map(id)) {
    await person.keepFile({ id: file, name: "a.txt", content: Readable.from([Buffer.from("a")]) });
  }
  await person.keep(withFile(1));
  await person.send([id(1)]);
  await person.keep(withFile(2));
  const { person: again } = await openWithOneTab(storage);
  const found = await Promise.all([11, 12, 13].map((file) => again.readFile(id(file))));
  assert.deepEqual(found.map(Boolean), [true, true, false]);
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
  const longReply = reply(5, 1, {
    body: [{ type: "TextualBody", purpose: "replying", value: "x".repeat(limits.letters + 1) }],
  });
  for (const item of [comment(1, "Wider"), comment(2, " "), long, reply(4, 9), longReply]) {
    await person.keep(item);
  }
  await assert.rejects(person.send([id(1), id(2)]), { reason: "nothing-said", about: id(2) });
  await assert.rejects(person.send([id(1), id(3)]), { reason: "too-long", about: id(3) });
  await assert.rejects(person.send([id(1), id(5)]), { reason: "too-long", about: id(5) });
  await assert.rejects(person.send([id(1), id(4)]), { reason: "comment-unknown", about: id(9) });
  assert.deepEqual([(await agent.read()).facts.length, (await agent.read()).unsentCount], [0, 5]);
});

test("values that the tool wrote have no limit", async () => {
  const { person, agent } = await openWithOneTab(memoryStorage());
  const value = "x".repeat(limits.letters + 1);
  const values = {
    type: "TextualBody",
    purpose: "editing",
    format: "application/json",
    value,
  } as const;
  await person.keep(comment(1, "Brighter", { body: [values] }));
  await person.send([id(1)]);
  assert.equal((await agent.read()).facts.length, 1);
});

test("a reply to a withdrawn comment is not sent", async () => {
  const session = await openWithOneTab(memoryStorage());
  const { person, agent } = session;
  await sentBatch(session, comment(1, "Wider"));
  await person.keep(reply(2, 1));
  await person.keep(comment(1, "Wider", withdrawn));
  await assert.rejects(person.send([id(1), id(2)]), { reason: "comment-withdrawn", about: id(2) });
  await person.send([id(1)]);
  await assert.rejects(person.send([id(2)]), { reason: "comment-withdrawn", about: id(2) });
  assert.equal((await agent.read()).unsentCount, 1);
});

test("a reply can be withdrawn after its comment was", async () => {
  const session = await openWithOneTab(memoryStorage());
  await sentBatch(session, comment(1, "Wider"), reply(2, 1));
  await sentBatch(session, comment(1, "Wider", withdrawn));
  await sentBatch(session, reply(2, 1, withdrawn));
  assert.equal((await session.agent.read()).unsentCount, 0);
});

test("what could not be written is sent once with the next try", async () => {
  for (const broken of ["append", "drop"] as const) {
    const storage = memoryStorage();
    let isBroken = true;
    const write = storage[broken] as (given: unknown) => Promise<void>;
    const failingOnce = async (given: unknown): Promise<void> => {
      if (isBroken) {
        isBroken = false;
        throw new Error("The disk is full.");
      }
      await write(given);
    };
    const { person, agent } = await openWithOneTab({ ...storage, [broken]: failingOnce });
    await person.keep(comment(1, "Wider"));
    await assert.rejects(person.send([id(1)]), /disk/);
    assert.equal((await agent.read()).unsentCount, 1);
    await person.send([id(1)]);
    assert.equal((await agent.read()).unsentCount, 0);
    assert.equal((await storage.load()).facts.length, 1, broken);
  }
});

test("each fact is newer than all before it, also after the clock was set back", async () => {
  const session = await openWithOneTab(memoryStorage());
  const { agent } = session;
  const began = new Date().toISOString();
  await sentBatch(session, comment(1, "Wider", { created: "2020-01-01T00:00:00.000Z" }));
  await sentBatch(session, comment(1, "Narrower"));
  const [, second] = (await agent.read()).facts;
  assert.ok(second?.type === "sent" && (second.batch.first.items[0].modified ?? "") >= began);
  const future = "2099-01-01T00:00:00.000Z";
  await agent.acknowledge(await sentBatch(session, comment(2, "Slow", { created: future })));
  await agent.answer([{ comment: id(2), status: "in-progress" }]);
  await sentBatch(session, comment(2, "Slower"));
  const times = (await agent.read()).facts.slice(2).map((fact) => {
    switch (fact.type) {
      case "sent":
        return fact.batch.created;
      case "answered":
        return fact.answer.created;
      default:
        return fact.at;
    }
  });
  assert.deepEqual(
    times,
    [...new Set(times)].toSorted((one, other) => one.localeCompare(other)),
  );
  assert.ok((times[1] ?? "") > future);
});

test("several answers are stored together or not at all", async () => {
  const storage = memoryStorage();
  const written: number[] = [];
  const session = await openWithOneTab({
    ...storage,
    append: async (facts) => {
      written.push(facts.length);
      await storage.append(facts);
    },
  });
  const { agent } = session;
  await agent.acknowledge(await sentBatch(session, comment(1, "Wider"), comment(2, "Slow")));
  const before = (await agent.read()).facts;
  const done = { comment: id(1), status: "done" } as const;
  await assert.rejects(agent.answer([done, { comment: id(9), status: "done" }]), {
    reason: "comment-unknown",
  });
  assert.equal((await agent.read()).facts, before);
  assert.equal(before[0]?.type === "sent" && before[0].batch.total, 2);
  await agent.answer([done, { comment: id(2), status: "declined", words: "It is not." }]);
  assert.deepEqual(written, [1, 1, 2], "one step is one write");
  const { threads } = merge(emptyState, (await agent.read()).facts);
  assert.deepEqual([...threads.values()].map(statusOf), ["done", "declined"]);
});

test("the last of several answers about one comment counts", async () => {
  for (let run = 0; run < 20; run += 1) {
    const session = await openWithOneTab(memoryStorage());
    await session.agent.acknowledge(await sentBatch(session, comment(1, "Wider")));
    await session.agent.answer([
      { comment: id(1), status: "in-progress" },
      { comment: id(1), status: "done" },
    ]);
    const { threads } = merge(emptyState, (await session.agent.read()).facts);
    assert.deepEqual([...threads.values()].map(statusOf), ["done"]);
  }
});

test("the agent never gets unsent words", async () => {
  const session = await openWithOneTab(memoryStorage());
  const { person, agent } = session;
  await agent.acknowledge(await sentBatch(session, comment(1, "Wider")));
  await person.keep(comment(1, "unsent-words"));
  await person.keep(comment(2, "unsent-words"));
  await person.keep(
    reply(3, 1, { body: [{ type: "TextualBody", purpose: "replying", value: "unsent-words" }] }),
  );
  const heard = [await agent.read(), await agent.listen(now)];
  assert.doesNotMatch(JSON.stringify(heard), /unsent-words/);
  assert.equal((await agent.read()).unsentCount, 3);
});

test("a comment keeps its number, and each page begins with 1", async () => {
  const storage = memoryStorage();
  const { person } = await openWithOneTab(storage);
  await person.keep(comment(1, "Wider"));
  await person.drop(id(1));
  await person.keep(
    comment(2, "Slow", { target: [{ ...target(31), source: "https://example.org/bays" }] }),
  );
  await person.keep(comment(2, "Slower"));
  await person.keep(reply(3, 2));
  await person.keep(comment(4, "Blue"));
  const { numberedComments } = await (await openWithOneTab(storage)).agent.read();
  assert.deepEqual(
    [...namesOf(numberedComments)].map(([one, { key, number }]) => [one, key, number]),
    [
      [id(1), "c1", 1],
      [id(2), "c2", 1],
      [id(4), "c3", 2],
    ],
  );
});

test("a comment that came without a number gets one at the start", async () => {
  const storage = memoryStorage();
  await storage.append([sent(10, comment(1, "Wider"))]);
  await storage.keep(comment(2, "Slow"));
  const { agent } = await openWithOneTab(storage);
  assert.deepEqual((await agent.read()).numberedComments, numbered(1, 2));
});

test("a step of its own is shown until the agent gives another sign, and is not stored", async () => {
  const storage = memoryStorage();
  const { agent, person } = await openWithOneTab(storage);
  const shown = windowIn(person);
  await agent.work("Running all tests");
  assert.equal(shown().presence.step?.words, "Running all tests");
  assert.deepEqual((await storage.load()).facts, []);
  void agent.listen(always);
  assert.equal(shown().presence.step, undefined);
  await agent.work("Reading the styles");
  assert.equal(shown().presence.isListening, true, "it can listen beside its work");
  agent.opens();
  const ending = new AbortController();
  const heard = agent.listen(ending.signal);
  await agent.work("Running all tests");
  ending.abort();
  assert.equal((await heard).type, "stopped");
  const { isListening, step } = shown().presence;
  assert.deepEqual([isListening, step?.words], [false, "Running all tests"], "its work goes on");
});

test("an answer is a sign of the agent", async () => {
  const session = await openWithOneTab(memoryStorage());
  const { agent, person } = session;
  await agent.acknowledge(await sentBatch(session, comment(1, "Wider")));
  await agent.work("Moving it");
  await agent.answer([{ comment: id(1), status: "done" }]);
  assert.equal(windowIn(person)().presence.step, undefined);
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
  assert.ok("lastHeard" in windowIn(session.person)().presence);
  assert.equal((await heardBatches(session.agent)).length, 1, "it waits until it is acknowledged");
});

test("a tool is active in the whole tab, also after a reload, and in no other", async () => {
  const { openTab, person } = await openWithOneTab(memoryStorage());
  const closing = new AbortController();
  const shown = windowIn(person, closing.signal);
  const other = windowIn(openTab());
  person.useTool("point");
  assert.deepEqual(
    [shown().tool, windowIn(person)().tool, other().tool],
    ["point", "point", undefined],
  );
  closing.abort();
  person.useTool(undefined);
  assert.equal(shown().tool, "point", "a window that was closed hears nothing more");
  assert.equal(windowIn(person)().tool, undefined);
});

test("a tab is forgotten when it is closed, and not when it loads again", async () => {
  const { openTab, person } = await openWithOneTab(memoryStorage());
  const closed = new AbortController();
  const tab = openTab(closed.signal);
  const loading = new AbortController();
  windowIn(tab, loading.signal);
  tab.useTool("point");
  loading.abort();
  const again = windowIn(tab);
  await person.keep(comment(1, "Wider"));
  assert.deepEqual([again().tool, again().unsent.length], ["point", 1]);
  closed.abort();
  await person.keep(comment(2, "Slow"));
  assert.equal(again().unsent.length, 1);
});

test("what is being written stays open through a reload, and the agent knows only that", async () => {
  const { person, agent } = await openWithOneTab(memoryStorage());
  const isOpen = async (): Promise<boolean> => (await agent.read()).isEditorOpen;
  const closing = new AbortController();
  const before = windowIn(person, closing.signal);
  const writing = { item: comment(1, "half-of-it") };
  person.setWriting(writing);
  assert.equal(before().writing, writing);
  assert.equal(await isOpen(), true);
  closing.abort();
  assert.equal(await isOpen(), false, "nobody writes in a tab that is closed");

  const after = windowIn(person);
  assert.equal(after().writing, writing);
  assert.equal(await isOpen(), true);
  assert.doesNotMatch(JSON.stringify(await agent.read()), /half-of-it/);
  person.setWriting(undefined);
  assert.equal(await isOpen(), false);
});

test("an editor that is open in one of two tabs is open for the agent", async () => {
  const { openTab, person, agent } = await openWithOneTab(memoryStorage());
  windowIn(openTab());
  windowIn(person);
  person.setWriting({ item: comment(1, "Wider") });
  assert.equal((await agent.read()).isEditorOpen, true);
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
    mark: { target: target(31) },
    gesture: { isJoining: false },
    box: { x: 1, y: 2, width: 3, height: 4 },
    path: "M1 2",
    from: { x: 0, y: 0, scale: 1 },
  };
  person.passMark(made);
  assert.deepEqual(heard, [["own", made]]);
});

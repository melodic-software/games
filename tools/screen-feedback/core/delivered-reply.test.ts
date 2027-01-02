import assert from "node:assert/strict";
import test from "node:test";

import { readDeliveredReply } from "./delivered-reply.ts";
import { comment, id } from "./fixtures/conversation.ts";
import { openWithOneTab } from "./fixtures/window.ts";
import { commentThreads, emptyState, merge, statusOf } from "./log.ts";
import { memoryStorage } from "./memory-storage.ts";

const uuid = (number: number): string => id(number).replace("urn:uuid:", "");

test("a reply is read with and without the name of its scheme", () => {
  const given = { inReplyTo: id(2), status: "question", text: "Which one?" };
  const expected = { id: id(1), inReplyTo: id(2), status: "question", text: "Which one?" };
  assert.deepEqual(readDeliveredReply({ ...given, id: uuid(1) }), expected);
  assert.deepEqual(readDeliveredReply({ ...given, id: id(1) }), expected);
});

test("a reply that says too little is an error that names it", () => {
  const right = { id: id(1), inReplyTo: id(2), status: "done" };
  for (const [given, says] of [
    [{ ...right, id: "1" }, /"id" of a reply is a UUID.*"1"/],
    [{ ...right, inReplyTo: undefined }, /"inReplyTo" of a reply is a UUID/],
    [{ ...right, status: "read" }, /"status" of a reply is one of in-progress, done/],
    [{ ...right, status: "question" }, /"question" needs a "text"/],
    [{ ...right, status: "declined", text: " " }, /"declined" needs a "text"/],
  ] as const) {
    assert.throws(() => readDeliveredReply(given), says);
  }
});

test("a reply that comes twice is there once, and one to something unknown is not there", async () => {
  const storage = memoryStorage();
  const { person, agent } = await openWithOneTab(storage, { itemsInBatch: 1 });
  await person.keep(comment(1, "Wider"));
  await person.send([id(1)]);
  const sent = (await storage.load()).events.find((event) => event.type === "sent");
  const { id: inReplyTo } = sent?.batch ?? assert.fail("Nothing was sent.");
  await agent.acknowledge(inReplyTo);
  const reply = { id: id(7), inReplyTo, status: "done", text: "It is wider." } as const;
  await agent.takeReply(reply);
  await agent.takeReply(reply);
  await agent.takeReply({ ...reply, id: id(8), inReplyTo: id(99), text: "For somebody else" });
  const { events } = await storage.load();
  const replies = events.flatMap((event) => (event.type === "replied" ? [event.reply] : []));
  assert.deepEqual(
    replies.map((one) => [one.id, one.target]),
    [[id(7), [id(1)]]],
  );
  const statuses = commentThreads(merge(emptyState, events)).map(statusOf);
  assert.deepEqual(statuses, ["done"]);
});

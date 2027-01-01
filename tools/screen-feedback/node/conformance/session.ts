import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { hasBody, type Item, newResponse } from "../../core/annotation.ts";
import type { AgentSession, Seen, Storage } from "../../core/contracts.ts";
import { contentOf } from "../../core/edit.ts";
import {
  acknowledged,
  at,
  cards,
  claim,
  comment,
  id,
  numbered,
  page,
  reply,
  response,
  sent,
  target,
  withdrawn,
} from "../../core/fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "../../core/fixtures/window.ts";
import { limits } from "../../core/limits.ts";
import { emptyState, merge, statusOf } from "../../core/log.ts";
import { namesOf } from "../../core/names.ts";
import { requestOn, requestsOpenOn } from "../../core/request-now.ts";
import type { AnswerToRequest } from "../../core/response.ts";

type Session = Awaited<ReturnType<typeof openWithOneTab>>;
const always = new AbortController().signal;
const now = AbortSignal.abort();
const wordsOf = (item: Item): string =>
  hasBody(item)
    ? item.body.map((one) => ("value" in one ? one.value : "")).join()
    : JSON.stringify(item["sf:response"]);

async function sentBatch({ person, agent }: Session, ...items: Item[]): Promise<string> {
  for (const item of items) {
    await person.keep(item);
  }
  await person.send(items.map((item) => item.id));
  return (await heardBatches(agent)).at(-1)?.id ?? assert.fail("Nothing waits.");
}
async function statusNow({ agent }: Session): Promise<string | undefined> {
  const thread = merge(emptyState, (await agent.read()).events).threads.get(id(1));
  return thread && statusOf(thread);
}
async function heardBatches(agent: AgentSession) {
  const heard = await agent.listen(now);
  return heard.type === "batches" ? heard.batches : [];
}

const choosing = (answer: string): AnswerToRequest[] => [{ question: "layout", answer }];
async function requestNow({ agent }: Session) {
  const state = merge(emptyState, (await agent.read()).events);
  return requestOn(state, page) ?? assert.fail("Nothing was requested.");
}
async function askedIn(session: Session): Promise<string> {
  return (await session.agent.request(page, cards)).id;
}
const about = (request: string) => ({ target: [request] as [string] });

const changedElsewhere = sent(20, comment(1, "Narrower", { modified: at(15) }));
const arrivals: readonly [string, (session: Session, storage: Storage) => Promise<Session>][] = [
  [
    "is read in",
    async (session) => {
      await session.agent.import([changedElsewhere]);
      return session;
    },
  ],
  [
    "is all that was read in before the program ended",
    async (_session, storage) => {
      await storage.append([changedElsewhere]);
      return openWithOneTab(storage);
    },
  ],
];
export const sessionSuite = (place: string, newStorage: () => Promise<Storage>): void =>
  void describe(`a session ${place}`, () => {
    test("words that change while they are sent are a change after sending", async () => {
      const session = await openWithOneTab(await newStorage());
      const { person, agent } = session;
      await person.keep(comment(1, "Wider"));
      await Promise.all([person.send([id(1)]), person.keep(comment(1, "Narrower"))]);
      assert.equal((await agent.read()).draftCount, 1);
      await person.send([id(1)]);
      const batches = await heardBatches(agent);
      assert.deepEqual(
        batches.map(({ items }) => items.map(wordsOf)),
        [["Narrower"]],
      );
    });

    test("a page that is loaded again learns which of its words were stored meanwhile", async () => {
      const { openTab } = await openWithOneTab(await newStorage());
      const tab = openTab();
      const [wide, slow] = [comment(1, "Wide"), comment(2, "Slow")];
      tab.setWriting({ item: wide });
      tab.setUnsaved([{ item: slow }]);
      await Promise.all([tab.keep({ item: wide }), tab.keep({ item: slow })]);
      const { writing, unsaved } = windowIn(tab)();
      assert.deepEqual(
        [writing, ...unsaved],
        [wide, slow].map((item) => ({ item, basedOn: contentOf(item) })),
      );

      const erased = { item: comment(1, ""), basedOn: contentOf(wide) };
      await tab.keep(erased);
      await tab.drop(erased);
      tab.setWriting({ item: wide, basedOn: contentOf(wide) });
      assert.equal(windowIn(tab)().writing?.basedOn, contentOf(wide));
    });

    test("a change that goes back to what was sent is none", async () => {
      const session = await openWithOneTab(await newStorage());
      await sentBatch(session, comment(1, "Wider"));
      await session.person.keep(comment(1, "Narrower"));
      await session.person.keep(comment(1, "Wider"));
      assert.equal((await session.agent.read()).draftCount, 0);
    });

    test("two windows that send the same comment send it once", async () => {
      const { person, agent } = await openWithOneTab(await newStorage());
      await person.keep(comment(1, "Wider"));
      await Promise.all([person.send([id(1)]), person.send([id(1)])]);
      assert.equal((await agent.read()).events.length, 1);
    });

    test("nothing is sent when one part of it cannot be", async () => {
      const { person, agent } = await openWithOneTab(await newStorage());
      const long = comment(3, "x".repeat(limits.letters + 1));
      const longReply = reply(5, 1, {
        body: [{ type: "TextualBody", purpose: "replying", value: "x".repeat(limits.letters + 1) }],
      });
      for (const item of [comment(1, "Wider"), comment(2, " "), long, reply(4, 2), longReply]) {
        await person.keep(item);
      }
      await assert.rejects(person.send([id(1), id(2)]), { reason: "nothing-said", about: id(2) });
      await assert.rejects(person.send([id(1), id(3)]), { reason: "too-long", about: id(3) });
      await assert.rejects(person.send([id(1), id(5)]), { reason: "too-long", about: id(5) });
      await assert.rejects(person.send([id(1), id(4)]), {
        reason: "comment-unknown",
        about: id(4),
      });
      assert.deepEqual(
        [(await agent.read()).events.length, (await agent.read()).draftCount],
        [0, 5],
      );
    });

    test("values that the tool wrote have no limit", async () => {
      const { person, agent } = await openWithOneTab(await newStorage());
      const value = "x".repeat(limits.letters + 1);
      const values = {
        type: "TextualBody",
        purpose: "editing",
        format: "application/json",
        value,
      } as const;
      await person.keep(comment(1, "Brighter", { body: [values] }));
      await person.send([id(1)]);
      assert.equal((await agent.read()).events.length, 1);
    });

    test("a reply to a withdrawn comment is not sent", async () => {
      const session = await openWithOneTab(await newStorage());
      const { person, agent } = session;
      await sentBatch(session, comment(1, "Wider"));
      await person.keep(reply(2, 1));
      await person.keep(comment(1, "Wider", withdrawn));
      await assert.rejects(person.send([id(1), id(2)]), {
        reason: "comment-withdrawn",
        about: id(2),
      });
      await person.send([id(1)]);
      await assert.rejects(person.send([id(2)]), { reason: "comment-withdrawn", about: id(2) });
      assert.equal((await agent.read()).draftCount, 1);
    });

    test("a reply can be withdrawn after its comment was", async () => {
      const session = await openWithOneTab(await newStorage());
      await sentBatch(session, comment(1, "Wider"), reply(2, 1));
      await sentBatch(session, comment(1, "Wider", withdrawn));
      await sentBatch(session, reply(2, 1, withdrawn));
      assert.equal((await session.agent.read()).draftCount, 0);
    });

    test("a reply is withdrawn alone, at once, and the agent can still answer", async () => {
      const session = await openWithOneTab(await newStorage());
      const { person, agent } = session;
      await agent.acknowledge(await sentBatch(session, comment(1, "Wider"), reply(2, 1)));
      await agent.reply([{ comment: id(1), status: "question", text: "Which one?" }]);
      await agent.acknowledge(await sentBatch(session, reply(3, 1)));
      await person.withdraw(id(3));
      const [batch] = await heardBatches(agent);
      assert.deepEqual(
        batch?.items.map((item) => [item.id, item["sf:status"]]),
        [[id(3), "withdrawn"]],
      );
      await agent.acknowledge(batch?.id ?? "");
      await person.withdraw(id(3));
      assert.deepEqual(await heardBatches(agent), [], "the agent hears of it once");
      assert.equal(await statusNow(session), "question");
      await agent.reply([{ comment: id(1), status: "done" }]);
      assert.equal(await statusNow(session), "done");
    });

    test("a draft stands in the way of what would take it along", async () => {
      const session = await openWithOneTab(await newStorage());
      const { person, agent } = session;
      const shown = windowIn(person);
      await sentBatch(session, comment(1, "Wider"), comment(2, "Slow"), comment(3, "Blue"));
      for (const item of [reply(4, 1), comment(2, "Slower"), comment(5, "New")]) {
        await person.keep(item);
      }
      await assert.rejects(person.withdraw(id(1)), { reason: "has-draft", about: id(1) });
      const names = { reason: "has-draft", about: id(1), others: [id(2)] };
      await assert.rejects(person.clear(), names);
      assert.equal(shown().events.length, 1);

      await person.drop(id(4));
      await person.drop(id(2));
      await person.clear();
      const { events, drafts } = shown();
      assert.deepEqual([events, drafts.map((item) => item.id)], [[], [id(5)]]);
      await person.keep(reply(6, 1));
      await assert.rejects(person.send([id(6)]), { reason: "comment-unknown", about: id(6) });
      assert.deepEqual(
        shown().drafts.map((item) => item.id),
        [id(5), id(6)],
        "a reply that came too late is kept, although it cannot be sent",
      );
      await person.keep(comment(7, "Next"));
      const { numberedComments } = await agent.read();
      assert.equal(namesOf(numberedComments).get(id(7))?.number, 5, "no number is used again");
    });

    test("an agent cannot clear what it has not read", async () => {
      const session = await openWithOneTab(await newStorage());
      const batch = await sentBatch(session, comment(1, "Wider"));
      await assert.rejects(session.agent.clear(), {
        reason: "batch-not-acknowledged",
        about: batch,
      });
      await session.agent.acknowledge(batch);
      await session.agent.clear();
      assert.deepEqual((await session.agent.read()).events, []);
    });

    for (const [name, arrive] of arrivals) {
      test(`a newer version that ${name} does not take words that are not sent`, async () => {
        const storage = await newStorage();
        const batch = sent(10, comment(1, "Wide"));
        await storage.append([batch]);
        await storage.keep(comment(1, "Wider", { modified: at(12) }));
        const { person, agent } = await arrive(await openWithOneTab(storage), storage);
        assert.deepEqual(windowIn(person)().drafts.map(wordsOf), ["Wider"]);
        await person.send([id(1)]);
        const batches = await heardBatches(agent);
        assert.deepEqual(
          batches.flatMap(({ items }) => items.map(wordsOf)),
          ["Wider"],
        );
      });
    }

    test("of a log with something that fits nowhere, nothing is read in", async () => {
      const { agent } = await openWithOneTab(await newStorage());
      const events = [sent(10, comment(1, "Wide")), acknowledged(11)];
      await assert.rejects(agent.import(events), { reason: "batch-unknown", about: id(11) });
      assert.deepEqual((await agent.read()).events, []);
    });

    test("what a person has read moves only forward, for every window of theirs and for nobody else", async () => {
      const storage = await newStorage();
      const { openTab, person, agent } = await openWithOneTab(storage);
      const [here, there] = [windowIn(person), windowIn(openTab())];
      await person.keep(comment(1, "Wider"));
      await person.send([id(1)]);
      for (const time of [at(3), at(5), at(4)]) {
        await person.markRead(id(1), time);
      }
      await person.markRead(id(2), at(5));
      const lastRead = { [id(1)]: at(5) };
      assert.deepEqual([here().lastRead, there().lastRead], [lastRead, lastRead]);
      assert.equal("lastRead" in (await agent.read()), false);
      const again = windowIn((await openWithOneTab(storage)).person);
      assert.deepEqual(again().lastRead, lastRead);

      await person.clear();
      assert.deepEqual(
        [here().lastRead, there().lastRead, (await storage.load()).lastRead],
        [{}, {}, {}],
      );
    });

    test("a history is read in with one message to each window, however long it is", async () => {
      const { person, agent } = await openWithOneTab(await newStorage());
      const shown = windowIn(person);
      const heard: string[] = [];
      person.open((push) => heard.push(push.type), always);
      await agent.import([
        sent(10, comment(1, "Wide"), comment(2, "Slow")),
        sent(11, comment(3, "Blue")),
      ]);
      assert.deepEqual(heard, ["session-state", "replaced"]);
      assert.deepEqual(shown().numberedComments, numbered(1, 2, 3));
    });

    test("an agent that listens hears at once what is read in", async () => {
      const { agent } = await openWithOneTab(await newStorage());
      const ending = new AbortController();
      const heard = agent.listen(ending.signal);
      await agent.import([sent(10, comment(1, "Wide"))]);
      ending.abort();
      assert.equal((await heard).type, "batches");
    });

    test("a page is outdated until its tab gets the next document", async () => {
      const { person, agent } = await openWithOneTab(await newStorage());
      const shown = windowIn(person);
      agent.tellNewVersion();
      assert.deepEqual([shown().isOutdated, windowIn(person)().isOutdated], [true, true]);
      person.loaded();
      assert.deepEqual([shown().isOutdated, windowIn(person)().isOutdated], [false, false]);
    });

    test("what could not be written is sent once with the next try", async () => {
      for (const broken of ["append", "drop"] as const) {
        const storage = await newStorage();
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
        assert.equal((await agent.read()).draftCount, 1);
        await person.send([id(1)]);
        assert.equal((await agent.read()).draftCount, 0);
        assert.equal((await storage.load()).events.length, 1, broken);
      }
    });

    test("each event is newer than all before it, also after the clock was set back", async () => {
      const session = await openWithOneTab(await newStorage());
      const { agent } = session;
      const began = new Date().toISOString();
      await sentBatch(session, comment(1, "Wider", { created: "2020-01-01T00:00:00.000Z" }));
      await sentBatch(session, comment(1, "Narrower"));
      const [, second] = (await agent.read()).events;
      assert.ok(second?.type === "sent" && (second.batch.first.items[0].modified ?? "") >= began);
      const future = "2099-01-01T00:00:00.000Z";
      await agent.acknowledge(await sentBatch(session, comment(2, "Slow", { created: future })));
      await agent.reply([{ comment: id(2), status: "in-progress" }]);
      await agent.showCallouts(page, [claim("Small")]);
      await agent.showCallouts(page, [claim("Smaller")]);
      await sentBatch(session, comment(2, "Slower"));
      const times = (await agent.read()).events.slice(2).map((event) => {
        switch (event.type) {
          case "sent":
            return event.batch.created;
          case "replied":
            return event.reply.created;
          case "requested":
            return event.request.created;
          default:
            return event.at;
        }
      });
      assert.deepEqual(
        times,
        [...new Set(times)].toSorted((one, other) => one.localeCompare(other)),
      );
      assert.ok((times[1] ?? "") > future);
    });

    test("several answers are stored together or not at all", async () => {
      const storage = await newStorage();
      const written: number[] = [];
      const session = await openWithOneTab({
        ...storage,
        append: async (events) => {
          written.push(events.length);
          await storage.append(events);
        },
      });
      const { agent } = session;
      await agent.acknowledge(await sentBatch(session, comment(1, "Wider"), comment(2, "Slow")));
      const before = (await agent.read()).events;
      const done = { comment: id(1), status: "done" } as const;
      await assert.rejects(agent.reply([done, { comment: id(9), status: "done" }]), {
        reason: "comment-unknown",
      });
      assert.equal((await agent.read()).events, before);
      assert.equal(before[0]?.type === "sent" && before[0].batch.total, 2);
      await agent.reply([done, { comment: id(2), status: "declined", text: "It is not." }]);
      assert.deepEqual(written, [1, 1, 2], "one step is one write");
      const { threads } = merge(emptyState, (await agent.read()).events);
      assert.deepEqual([...threads.values()].map(statusOf), ["done", "declined"]);
    });

    test("the last of several answers about one comment counts", async () => {
      for (let run = 0; run < 20; run += 1) {
        const session = await openWithOneTab(await newStorage());
        await session.agent.acknowledge(await sentBatch(session, comment(1, "Wider")));
        await session.agent.reply([
          { comment: id(1), status: "in-progress" },
          { comment: id(1), status: "done" },
        ]);
        const { threads } = merge(emptyState, (await session.agent.read()).events);
        assert.deepEqual([...threads.values()].map(statusOf), ["done"]);
      }
    });

    test("the agent never gets the words of a draft", async () => {
      const session = await openWithOneTab(await newStorage());
      const { person, agent } = session;
      await agent.acknowledge(await sentBatch(session, comment(1, "Wider")));
      await person.keep(comment(1, "words-of-a-draft"));
      await person.keep(comment(2, "words-of-a-draft"));
      await person.keep(
        reply(3, 1, {
          body: [{ type: "TextualBody", purpose: "replying", value: "words-of-a-draft" }],
        }),
      );
      const heard = [await agent.read(), await agent.listen(now)];
      assert.doesNotMatch(JSON.stringify(heard), /words-of-a-draft/);
      const { draftCount, draftsSince } = await agent.read();
      assert.deepEqual([draftCount, draftsSince], [3, at(0)]);
    });

    test("a comment keeps its number, and each page begins with 1", async () => {
      const storage = await newStorage();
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
      const storage = await newStorage();
      await storage.append([sent(10, comment(1, "Wider"))]);
      await storage.keep(comment(2, "Slow"));
      const { agent } = await openWithOneTab(storage);
      assert.deepEqual((await agent.read()).numberedComments, numbered(1, 2));
    });

    test("a step of its own is shown until the agent gives another sign, and is not stored", async () => {
      const storage = await newStorage();
      const { agent, person } = await openWithOneTab(storage);
      const shown = windowIn(person);
      await agent.tellProgress("Running all tests");
      assert.equal(shown().presences[0]?.step?.text, "Running all tests");
      assert.deepEqual((await storage.load()).events, []);
      void agent.listen(always);
      assert.equal(shown().presences[0]?.step, undefined);
      await agent.tellProgress("Reading the styles");
      assert.equal(shown().presences[0]?.isListening, true, "it can listen beside its work");
      agent.opens();
      const ending = new AbortController();
      const heard = agent.listen(ending.signal);
      await agent.tellProgress("Running all tests");
      ending.abort();
      assert.equal((await heard).type, "stopped");
      const { isListening, step } = shown().presences[0] ?? {};
      assert.deepEqual([isListening, step?.text], [false, "Running all tests"], "its work goes on");
    });

    test("an answer is a sign of the agent", async () => {
      const session = await openWithOneTab(await newStorage());
      const { agent, person } = session;
      await agent.acknowledge(await sentBatch(session, comment(1, "Wider")));
      await agent.tellProgress("Moving it");
      await agent.reply([{ comment: id(1), status: "done" }]);
      assert.equal(windowIn(person)().presences[0]?.step, undefined);
    });

    test("one agent listens at a time, and hears at once what is sent", async () => {
      const session = await openWithOneTab(await newStorage());
      const presences: boolean[] = [];
      session.person.open((push) => {
        if (push.type === "presences") {
          presences.push(...push.presences.map(({ isListening }) => isListening));
        }
      }, always);
      const older = session.agent.listen(always);
      const newer = session.agent.listen(always);
      assert.deepEqual(await older, { type: "replaced" });
      await session.person.keep(comment(1, "Wider"));
      await session.person.send([id(1)]);
      assert.equal((await newer).type, "batches");
      assert.deepEqual(presences, [true, true, false]);
      assert.ok("lastHeard" in (windowIn(session.person)().presences[0] ?? {}));
      assert.equal(
        (await heardBatches(session.agent)).length,
        1,
        "it waits until it is acknowledged",
      );
    });

    test("two agents ask on one page, and each hears the answers to its own question", async () => {
      const storage = await newStorage();
      const session = await openWithOneTab(storage);
      const { person, agentNamed } = session;
      const [planner, painter] = [agentNamed("Planner"), agentNamed("Painter")];
      const [plan, paint] = [
        await planner.request(page, cards),
        await painter.request(page, cards),
      ];
      const open = requestsOpenOn(merge(emptyState, (await planner.read()).events), page);
      assert.deepEqual(
        open.map(({ agent, request }) => [agent, request.id]),
        [
          ["Planner", plan.id],
          ["Painter", paint.id],
        ],
      );

      const marked: AnswerToRequest = { question: "layout", answer: "table", comments: [id(3)] };
      const items = [
        response(1, 0, choosing("cards"), about(plan.id)),
        response(2, 0, [marked], about(paint.id)),
        comment(3, "This row"),
        comment(4, "Wider"),
      ];
      for (const item of items) {
        await person.keep(item);
      }
      const hearing = [planner, painter, session.agent].map((agent) => agent.listen(always));
      await person.send(items.map((item) => item.id));
      const heard = (await Promise.all(hearing)).map((one) =>
        one.type === "batches" ? one.batches : [],
      );
      assert.deepEqual(
        heard.map((batches) => batches.map((batch) => batch.items.map((item) => item.id))),
        [[[id(1)], [id(4)]], [[id(2), id(3)], [id(4)]], [[id(4)]]],
      );

      for (const { id: batch } of heard[0] ?? []) {
        await planner.acknowledge(batch);
      }
      assert.deepEqual(planner.waiting(), []);
      assert.deepEqual(session.agent.waiting(), [], "who acknowledges a comment first has it");
      assert.deepEqual(
        painter.waiting().map((batch) => batch.items.map((item) => item.id)),
        [[id(2), id(3)]],
      );
      const { agentNamed: later } = await openWithOneTab(storage);
      assert.equal(later("Painter").waiting().length, 1, "it waits in the next session too");
    });

    test("each agent replaces its own question, its own listener and its own step only", async () => {
      const session = await openWithOneTab(await newStorage());
      const { agent, agentNamed, person } = session;
      const planner = agentNamed("Planner");
      const older = planner.listen(always);
      const unnamed = agent.listen(now);
      const newer = agentNamed("Planner").listen(now);
      assert.deepEqual(
        (await Promise.all([older, unnamed, newer])).map(({ type }) => type),
        ["replaced", "stopped", "stopped"],
      );
      const batch = await sentBatch(session, comment(1, "Wider"));
      await agent.tellProgress("Reading");
      await planner.tellProgress("Planning");
      await planner.acknowledge(batch);
      assert.deepEqual(
        windowIn(person)().presences.map((one) => [one.agent, one.step?.text]),
        [
          ["Planner", undefined],
          [undefined, "Reading"],
        ],
      );
      const first = await agent.request(page, cards);
      await planner.request(page, cards);
      const second = await planner.request(page, cards);
      assert.deepEqual(
        requestsOpenOn(merge(emptyState, (await agent.read()).events), page).map(
          (one) => one.request.id,
        ),
        [first.id, second.id],
      );
    });

    test("who watches sees each event and each agent, and takes nothing over", async () => {
      const session = await openWithOneTab(await newStorage());
      const { agent, person, watch } = session;
      await agent.request(page, cards);
      const seen: Seen[] = [];
      const gone = new AbortController();
      const listening = agent.listen(always);
      watch((one) => seen.push(one), gone.signal);
      const { events } = await agent.read();
      assert.deepEqual(
        seen.map((one) => [one.events, one.agents?.map(({ isListening }) => isListening)]),
        [[events, [true]]],
      );
      await person.keep(comment(1, "Not sent yet"));
      assert.equal(seen.length, 1, "a draft is not told");
      await person.send([id(1)]);
      const heard = await listening;
      assert.ok(heard.type === "batches", "the agent still hears it");
      assert.deepEqual(
        seen.flatMap(({ event }) => (event ? [event.type] : [])),
        ["sent"],
      );
      await agent.acknowledge(heard.batches[0].id);
      await person.clear();
      assert.deepEqual(seen.at(-1), { events: [] });
      gone.abort();
      const { length } = seen;
      await agent.tellProgress("Reading");
      assert.equal(seen.length, length);
    });

    test("an answer given in another window reaches the agent that asked", async () => {
      const session = await openWithOneTab(await newStorage());
      const planner = session.agentNamed("Planner");
      const { id: request } = await planner.request(page, cards);
      const elsewhere = session.openTab();
      await elsewhere.keep({ item: response(1, 0, choosing("cards"), about(request)) });
      await elsewhere.send([id(1)]);
      assert.equal(planner.waiting().length, 1);
      const [now] = requestsOpenOn(merge(emptyState, windowIn(session.person)().events), page);
      assert.deepEqual(now?.answers, choosing("cards"), "the page shows it too");
    });

    test("a tool is active in the whole tab, also after a reload, and in no other", async () => {
      const { openTab, person } = await openWithOneTab(await newStorage());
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
      const { openTab, person } = await openWithOneTab(await newStorage());
      const closed = new AbortController();
      const tab = openTab(closed.signal);
      const loading = new AbortController();
      windowIn(tab, loading.signal);
      tab.useTool("point");
      loading.abort();
      const again = windowIn(tab);
      await person.keep(comment(1, "Wider"));
      assert.deepEqual([again().tool, again().drafts.length], ["point", 1]);
      closed.abort();
      await person.keep(comment(2, "Slow"));
      assert.equal(again().drafts.length, 1);
    });

    test("what is being written stays open through a reload, and the agent knows only that", async () => {
      const { person, agent } = await openWithOneTab(await newStorage());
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
      const { openTab, person, agent } = await openWithOneTab(await newStorage());
      windowIn(openTab());
      windowIn(person);
      person.setWriting({ item: comment(1, "Wider") });
      assert.equal((await agent.read()).isEditorOpen, true);
    });

    test("a mark from a frame reaches the documents of its own tab", async () => {
      const { openTab, person } = await openWithOneTab(await newStorage());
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

    test("a request reaches each window, has no number and is there in the next session", async () => {
      const storage = await newStorage();
      const session = await openWithOneTab(storage);
      const shown = windowIn(session.person);
      const request = await session.agent.request(page, cards);
      assert.deepEqual(shown().events, [{ type: "requested", request }]);
      assert.deepEqual(shown().numberedComments, []);
      const next = await openWithOneTab(storage);
      assert.deepEqual((await requestNow(next)).request, request);
      assert.deepEqual((await next.agent.read()).numberedComments, []);
    });

    test("a response is kept, dropped, sent, tellNewVersion and withdrawn as a comment is", async () => {
      const storage = await newStorage();
      const session = await openWithOneTab(storage);
      const { person, agent } = session;
      const request = await askedIn(session);
      const table = response(1, 0, choosing("table"), about(request));
      await person.keep(table);
      assert.deepEqual((await storage.load()).drafts, [table]);
      assert.equal((await agent.read()).draftCount, 1);
      assert.deepEqual(await heardBatches(agent), []);
      await person.drop(id(1));
      assert.equal((await agent.read()).draftCount, 0);

      await agent.acknowledge(await sentBatch(session, table));
      assert.deepEqual((await requestNow(session)).answers, choosing("table"));
      const next = { ...table, "sf:response": { isFinished: true, answers: choosing("cards") } };
      await person.keep(next);
      await person.keep(table);
      assert.equal((await agent.read()).draftCount, 0, "it is again what was sent");
      await agent.acknowledge(await sentBatch(session, next));
      assert.deepEqual((await requestNow(session)).answers, choosing("cards"));

      await person.withdraw(id(1));
      const [batch] = await heardBatches(agent);
      assert.deepEqual(
        batch?.items.map((item) => [item.id, item["sf:status"]]),
        [[id(1), "withdrawn"]],
      );
      assert.deepEqual((await requestNow(session)).answers, []);
      await agent.acknowledge(batch?.id ?? "");
      await sentBatch(session, newResponse(request, { isFinished: true, answers: [] }));
      assert.equal((await requestNow(session)).isFinished, true);
    });

    test("a response that says nothing, or too much, or answers nothing known is not sent", async () => {
      const session = await openWithOneTab(await newStorage());
      const { person, agent } = session;
      const request = await askedIn(session);
      await sentBatch(session, comment(9, "Wider"));
      const long = "x".repeat(limits.letters + 1);
      const refused: [Item, string][] = [
        [response(1, 0, [], about(request)), "nothing-said"],
        [response(2, 0, [{ question: "layout" }], about(request)), "nothing-said"],
        [response(3, 0, [{ question: "layout", text: " " }], about(request)), "nothing-said"],
        [response(4, 0, [{ question: "layout", text: long }], about(request)), "too-long"],
        [response(5, 0, [{ question: "layout", answer: long }], about(request)), "too-long"],
        [response(6, 77, choosing("cards")), "comment-unknown"],
        [response(7, 9, choosing("cards")), "comment-unknown"],
      ];
      for (const [item, reason] of refused) {
        await person.keep(item);
        await assert.rejects(person.send([item.id]), { reason, about: item.id });
      }
      assert.equal((await agent.read()).events.length, 2);
    });

    test("the agent answers a question about a request as it answers a comment", async () => {
      const session = await openWithOneTab(await newStorage());
      const { agent } = session;
      const request = await askedIn(session);
      const answer = { comment: request, status: "done", text: "Yes" } as const;
      await assert.rejects(agent.reply([answer]), { reason: "nothing-said" });
      const batch = await sentBatch(
        session,
        reply(1, 0, { ...about(request), "sf:step": "layout" }),
      );
      await assert.rejects(agent.reply([answer]), { reason: "batch-not-acknowledged" });
      await agent.acknowledge(batch);
      await agent.reply([answer]);
      const thread = merge(emptyState, (await agent.read()).events).threads.get(request);
      assert.equal(thread && statusOf(thread), "done");
    });

    test("a request is withdrawn, and answers that the person had begun can still be sent", async () => {
      const session = await openWithOneTab(await newStorage());
      const { person, agent } = session;
      const request = await askedIn(session);
      const isOpen = async (): Promise<boolean> =>
        requestOn(merge(emptyState, (await agent.read()).events), page) !== undefined;
      await person.keep(response(1, 0, choosing("table"), about(request)));
      await person.keep(reply(2, 0, about(request)));
      await agent.withdraw(request);
      const { events } = await agent.read();
      await agent.withdraw(request);
      assert.equal((await agent.read()).events.length, events.length, "it is withdrawn once");
      assert.equal(await isOpen(), false);
      await assert.rejects(person.send([id(2)]), { reason: "request-withdrawn", about: id(2) });
      await agent.acknowledge(
        await sentBatch(session, response(1, 0, choosing("table"), about(request))),
      );
      await assert.rejects(agent.reply([{ comment: request, status: "done" }]), {
        reason: "request-withdrawn",
        about: request,
      });
      await assert.rejects(agent.withdraw(id(9)), { reason: "comment-unknown", about: id(9) });
    });

    test("a history with a request is cleared and read in again as a whole", async () => {
      const session = await openWithOneTab(await newStorage());
      const { person, agent } = session;
      const request = await askedIn(session);
      await agent.acknowledge(
        await sentBatch(session, response(1, 0, choosing("cards"), about(request))),
      );
      const { events } = await agent.read();
      const before = await requestNow(session);
      await person.keep(response(2, 0, choosing("table"), about(request)));
      await assert.rejects(person.clear(), { reason: "has-draft", about: request });
      await person.drop(id(2));
      await person.clear();
      assert.deepEqual((await agent.read()).events, []);
      assert.equal(await agent.import(events), events.length);
      assert.equal(await agent.import(events), 0);
      assert.deepEqual(await requestNow(session), before);
    });

    test("what is sent for a reader of single comments comes in batches of one", async () => {
      const { person, agent } = await openWithOneTab(await newStorage(), { itemsInBatch: 1 });
      for (const number of [1, 2, 3]) {
        await person.keep(comment(number, `Words ${number}`));
      }
      await person.send([id(3), id(1), id(2)]);
      const batches = await heardBatches(agent);
      assert.deepEqual(
        batches.map(({ items }) => items.map((item) => item.id)),
        [[id(3)], [id(1)], [id(2)]],
      );
    });
  });

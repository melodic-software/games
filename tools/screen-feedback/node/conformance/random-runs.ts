import assert from "node:assert/strict";
import { mock, test } from "node:test";

import * as fc from "fast-check";

import { hasBody, type Item, isResponse } from "../../core/annotation.ts";
import type { AgentSession, SessionState, Storage } from "../../core/contracts.ts";
import { cards, comment, page, reply, response } from "../../core/fixtures/conversation.ts";
import { openWithOneTab, type Person, windowIn } from "../../core/fixtures/window.ts";
import type { LogEvent } from "../../core/generated/feedback-log.ts";
import {
  type AnyThread,
  commentThreads,
  emptyState,
  isAboutRequest,
  isSent,
  merge,
  newestIn,
  newestOf,
  type State,
  statusOf,
  threadIdOf,
} from "../../core/log.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import type { WaitingBatch } from "../../core/query.ts";
import { Refused } from "../../core/refused.ts";
import type { Stored } from "../../core/stored.ts";

type Turns = readonly (readonly number[])[];
type Session = Awaited<ReturnType<typeof openWithOneTab>>;

class Ended extends Error {}

function endingAfter(storage: Storage, steps: number): Storage {
  let left = steps;
  const step =
    <Given extends unknown[]>(write: (...given: Given) => Promise<void>) =>
    async (...given: Given): Promise<void> => {
      if (left === 0) {
        throw new Ended();
      }
      left -= 1;
      await write(...given);
    };
  return {
    ...storage,
    append: step(storage.append),
    clearLog: step(storage.clearLog),
    keep: step(storage.keep),
    drop: step(storage.drop),
    giveNumber: step(storage.giveNumber),
  };
}

const byId = (one: Item, other: Item): number => one.id.localeCompare(other.id);
const sorted = (shown: SessionState): SessionState => ({
  ...shown,
  unsent: shown.unsent.toSorted(byId),
});
const threadsIn = ({ events }: Pick<SessionState, "events">): AnyThread[] => [
  ...merge(emptyState, events).threads.values(),
];
const commentThreadsIn = ({ events }: Pick<SessionState, "events">) =>
  commentThreads(merge(emptyState, events));
const beginningOf = (thread: AnyThread): string =>
  isAboutRequest(thread) ? thread.request.id : thread.comment.id;
const sentIn = (stored: Pick<SessionState, "events">): Item[] =>
  threadsIn(stored).flatMap(({ messages }) =>
    messages.flatMap((one): Item[] => (one.by === "user" ? [one.item] : [])),
  );
const itemsSeenIn = (stored: Stored): Map<string, Item> =>
  new Map([...sentIn(stored), ...stored.unsent].map((item) => [item.id, item]));
const canBeWithdrawnIn = (stored: Stored): Item[] =>
  sentIn(stored).filter((item) => isResponse(item) || item.motivation === "commenting");
const answering = (words: string) => [{ question: "layout", text: words }];
const isWithdrawn = (item: Item): boolean => item["sf:status"] === "withdrawn";
const wordsOf = (item: Item): string => {
  if (isWithdrawn(item)) {
    return `${item.id} withdrawn`;
  }
  const [first] = hasBody(item) ? item.body : item["sf:response"].answers;
  const words =
    first && ("text" in first ? first.text : "value" in first && "type" in first && first.value);
  return words || "";
};
const pictureOf = (state: State): unknown[] =>
  [...state.threads]
    .map(([id, thread]) => [
      id,
      statusOf(thread),
      thread.messages.map((one) => [one.item.id, one.by === "user" && wordsOf(one.item)]),
    ])
    .toSorted(([one], [other]) => String(one).localeCompare(String(other)));

const aSecondPasses = (): void => mock.timers.tick(1000);

async function waitingFor(agent: AgentSession): Promise<readonly WaitingBatch[]> {
  const heard = await agent.listen(AbortSignal.abort());
  return heard.type === "batches" ? heard.batches : [];
}

class Run {
  #choices: number[] = [];
  readonly #random = (below: number): number => (this.#choices.shift() ?? 0) % below;
  readonly #storage: Storage;
  readonly #inbox = new Map<string, Item>();
  readonly #acknowledged = new Set<string>();
  #copies: (readonly LogEvent[])[] = [[]];
  readonly #possibleWords = new Map<string, readonly string[]>();
  #session: Session | undefined;
  #windows: (() => SessionState)[] = [];
  #written = 0;

  constructor(storage: Storage) {
    this.#storage = storage;
  }

  async play(turns: Turns): Promise<void> {
    for (const turn of turns) {
      aSecondPasses();
      this.#choices = [...turn];
      try {
        if (!this.#session) {
          this.#session = await openWithOneTab(endingAfter(this.#storage, this.#random(12)));
          this.#windows = [windowIn(this.#session.person), windowIn(this.#session.openTab())];
        }
        const shown = this.#windows[this.#random(2)] ?? assert.fail();
        await (this.#random(3) === 0
          ? this.#agentTurn(this.#session)
          : this.#personTurn(this.#session, shown()));
      } catch (error) {
        assert.ok(error instanceof Ended, String(error));
        this.#session = undefined;
      }
      await this.#checkStored();
      if (this.#session) {
        const now = sorted(windowIn(this.#session.person)());
        assert.deepEqual(
          this.#windows.map((shown) => sorted(shown())),
          [now, now],
        );
      }
    }
  }

  async #personTurn({ person }: Session, shown: SessionState): Promise<void> {
    const turn = this.#random(10);
    const last = shown.unsent.at(-1);
    const sent = canBeWithdrawnIn(shown)[this.#random(this.#written + 1)];
    if (turn === 8) {
      await this.#clear(person, shown);
    } else if (turn === 9 && sent) {
      await this.#withdraw(person, shown, sent);
    } else if (turn < 3) {
      await this.#send(person, shown);
    } else if (turn === 3 && last) {
      await this.#drop(person, shown, last.id);
    } else {
      const item =
        turn === 4 && sent
          ? ({ ...sent, "sf:status": "withdrawn" } as const)
          : this.#nextItem(shown);
      await this.#expect(item.id, wordsOf(item), () => person.keep(item));
    }
  }

  async #expect(id: string, words: string, act: () => Promise<void>): Promise<void> {
    this.#possibleWords.set(id, [...(this.#possibleWords.get(id) ?? [""]), words]);
    await act();
    this.#possibleWords.set(id, [words]);
  }

  async #drop(person: Person, stored: Stored, id: string): Promise<void> {
    const sent = itemsSeenIn({ ...stored, unsent: [] }).get(id);
    await this.#expect(id, sent ? wordsOf(sent) : "", () => person.drop(id));
  }

  async #withdraw(person: Person, shown: SessionState, sent: Item): Promise<void> {
    const isInTheWay = shown.unsent.some((item) => [item.id, threadIdOf(item)].includes(sent.id));
    const act = (): Promise<void> => person.withdraw(sent.id);
    await (isInTheWay
      ? assert.rejects(act, { reason: "not-sent-yet" })
      : this.#expect(sent.id, wordsOf({ ...sent, "sf:status": "withdrawn" }), act));
  }

  async #clear(person: Person, shown: SessionState): Promise<void> {
    const { events, unsent } = shown;
    const { threads } = merge(emptyState, events);
    if (unsent.some((item) => threads.has(threadIdOf(item)))) {
      await assert.rejects(() => person.clear(), { reason: "not-sent-yet" });
      return;
    }
    const cleared = [...itemsSeenIn({ events, unsent: [], numberedComments: [] }).values()];
    for (const item of cleared) {
      this.#possibleWords.set(item.id, [wordsOf(item), ""]);
    }
    this.#acknowledged.clear();
    await person.clear();
    for (const { id } of cleared) {
      this.#possibleWords.set(id, [""]);
    }
  }

  async #changedInACopy(events: readonly LogEvent[]): Promise<readonly LogEvent[]> {
    aSecondPasses();
    const { person, agent } = await openWithOneTab(memoryStorage());
    await agent.import(events);
    for (const sent of commentThreadsIn({ events }).filter(
      (one) => statusOf(one) !== "withdrawn",
    )) {
      this.#written += 1;
      await person.keep({ ...sent.comment, body: comment(0, `words ${this.#written}`).body });
      await person.send([sent.comment.id]);
    }
    aSecondPasses();
    return (await agent.read()).events;
  }

  async #readInCopy(agent: AgentSession): Promise<void> {
    const copy = this.#copies[this.#random(this.#copies.length)] ?? [];
    const { unsent } = await this.#storage.load();
    const mine = new Set(unsent.map(({ id }) => id));
    for (const item of itemsSeenIn({ events: copy, unsent: [], numberedComments: [] }).values()) {
      if (!mine.has(item.id)) {
        const words = this.#possibleWords.get(item.id) ?? [""];
        this.#possibleWords.set(item.id, [...words, wordsOf(item)]);
      }
    }
    await agent.import(copy);
    const { events } = await agent.read();
    assert.equal(new Set(events.map((event) => JSON.stringify(event))).size, events.length);
    assert.equal(await agent.import(copy), 0, "reading it in again changes nothing");
  }

  async #send(person: Person, stored: Stored): Promise<void> {
    try {
      await person.send(stored.unsent.map(({ id }) => id));
    } catch (error) {
      if (!(error instanceof Refused)) {
        throw error;
      }
      assert.match(error.reason, /^(comment|request)-withdrawn$/);
      await this.#drop(person, stored, error.about);
      const unsent = stored.unsent.filter(({ id }) => id !== error.about);
      await this.#send(person, { ...stored, unsent });
    }
  }

  #nextItem(shown: SessionState): Item {
    this.#written += 1;
    const words = `words ${this.#written}`;
    const older = [...itemsSeenIn(shown).values()][this.#random(this.#written)];
    const thread = threadsIn(shown)[this.#random(this.#written)];
    if (older?.motivation === "commenting") {
      return { ...older, body: comment(0, words).body };
    }
    const responded = response(this.#written, 0, answering(words));
    if (older && isResponse(older)) {
      return { ...older, "sf:response": responded["sf:response"] };
    }
    const replied = reply(this.#written, 0, {
      body: [{ type: "TextualBody", purpose: "replying", value: words }],
    });
    if (older) {
      return { ...older, body: replied.body };
    }
    if (!thread) {
      return comment(this.#written, words);
    }
    const isAnswering = isAboutRequest(thread) && this.#random(3) > 0;
    return { ...(isAnswering ? responded : replied), target: [beginningOf(thread)] };
  }

  async #receive(agent: AgentSession) {
    const batches = await waitingFor(agent);
    for (const { id, items } of batches) {
      assert.ok(!this.#acknowledged.has(id), `${id} arrives again`);
      this.#take(id, items);
    }
    return batches;
  }

  async #agentTurn({ agent }: Session): Promise<void> {
    const copying = this.#random(6);
    if (copying === 1) {
      const { events } = await agent.read();
      this.#copies.push(this.#random(2) === 0 ? events : await this.#changedInACopy(events));
    } else if (copying === 2) {
      await this.#readInCopy(agent);
    } else if (copying === 3) {
      await agent.request(page, cards);
    } else if (copying === 4) {
      await this.#withdrawRequest(agent);
    }
    for (const { id } of await this.#receive(agent)) {
      if (this.#random(3) > 0) {
        await agent.acknowledge(id);
        this.#acknowledged.add(id);
      }
    }
    const open = threadsIn(await agent.read()).find(
      (thread) => statusOf(thread) === "read" && newestIn(thread.messages)?.by === "user",
    );
    if (open) {
      await agent.reply([{ comment: beginningOf(open), status: "done" }]);
    }
  }

  async #withdrawRequest(agent: AgentSession): Promise<void> {
    const requests = threadsIn(await agent.read()).filter(isAboutRequest);
    const thread = requests[this.#random(this.#written + 1)];
    if (thread) {
      await agent.withdraw(thread.request.id);
    }
  }

  #take(batch: string, items: readonly Item[]): void {
    for (const item of items) {
      const { id, created, modified = created } = item;
      this.#inbox.set(`${batch} ${id} ${modified}`, item);
    }
  }

  async #checkStored(): Promise<void> {
    const items = itemsSeenIn(await this.#storage.load());
    for (const [id, possible] of this.#possibleWords) {
      const item = items.get(id);
      const words = item ? wordsOf(item) : "";
      assert.ok(possible.includes(words), `${id} says "${words}", not ${possible.join(" or ")}.`);
      this.#possibleWords.set(id, [words]);
    }
  }

  async #answeredInACopy(): Promise<readonly LogEvent[]> {
    const { events } = await this.#storage.load();
    const elsewhere = memoryStorage();
    const { agent } = await openWithOneTab({
      ...elsewhere,
      load: async () => ({ ...(await elsewhere.load()), events }),
    });
    for (const { id } of await waitingFor(agent)) {
      await agent.acknowledge(id);
    }
    for (const {
      comment: { id },
    } of commentThreadsIn({ events }).filter((one) => statusOf(one) !== "withdrawn")) {
      await agent.reply([{ comment: id, status: "done" }]);
    }
    return (await agent.read()).events;
  }

  async checkImport(later: Turns): Promise<void> {
    const there = await this.#answeredInACopy();
    await this.play(later);
    const { events: here } = await this.#storage.load();
    const [before, both] = [merge(emptyState, here), merge(emptyState, [...here, ...there])];
    assert.deepEqual(pictureOf(merge(emptyState, [...there, ...here])), pictureOf(both));
    assert.equal(merge(both, [...there, ...here]), both, "reading it again changes nothing");
    const sentAt = (one: State, batch: string): string => one.batches.get(batch)?.created ?? "";
    const answered = merge(emptyState, there);
    const lastAnswered = newestOf([...answered.batches.keys()].map((id) => sentAt(answered, id)));
    for (const [id, thread] of before.threads) {
      const isNewer = thread.messages.some(
        (one) =>
          one.by === "user" && !isWithdrawn(one.item) && sentAt(before, one.batch) > lastAnswered,
      );
      const together = both.threads.get(id) ?? assert.fail();
      const isWithdrawnThere = isAboutRequest(together) && together.isWithdrawn;
      if (isNewer && !isWithdrawnThere && ["sent", "read"].includes(statusOf(thread))) {
        const status = statusOf(together);
        assert.ok(["sent", "read"].includes(status), `${id} is ${status}`);
      }
    }
  }

  async checkRestored(): Promise<void> {
    const { person, agent } = await openWithOneTab(this.#storage);
    const { events } = await agent.read();
    const now = async () => {
      const { events: all, numberedComments } = await agent.read();
      return [pictureOf(merge(emptyState, all)), await waitingFor(agent), numberedComments];
    };
    const before = await now();
    await person.clear();
    await agent.import(events);
    assert.deepEqual(await now(), before);
  }

  async neverArrived(): Promise<string[]> {
    const { person, agent } = await openWithOneTab(this.#storage);
    const { events, unsent } = windowIn(person)();
    const state = merge(emptyState, events);
    assert.ok(!unsent.some((item) => isSent(state, item)), "what was sent is not shown as unsent");
    await this.#send(person, windowIn(person)());
    await this.#receive(agent);
    const arrived = [...this.#inbox.values()];
    const versions = arrived.map(({ id, created, modified = created }) => `${id} ${modified}`);
    assert.equal(new Set(versions).size, versions.length, "nothing arrives twice");
    const stored = [...this.#possibleWords.values()].flatMap(([words]) => words || []);
    return stored.filter((words) => !arrived.some((item) => wordsOf(item) === words));
  }
}

const choices = fc.array(fc.nat(23), { minLength: 9, maxLength: 9 });
const turns = fc.array(choices, { maxLength: 20, size: "max" });

export const randomRuns = (
  place: string,
  newStorage: () => Promise<Storage>,
  numRuns: number,
): void =>
  void test(`in random runs ${place} that end between any two steps, nothing is lost or arrives twice`, async (t) => {
    mock.timers.enable({ apis: ["Date"], now: Date.now() });
    t.after(() => mock.timers.reset());
    await fc.assert(
      fc.asyncProperty(turns, turns, async (first, later) => {
        const run = new Run(await newStorage());
        await run.play(first);
        await run.checkImport(later);
        assert.deepEqual(await run.neverArrived(), []);
        await run.checkRestored();
      }),
      { seed: 7, numRuns },
    );
  });

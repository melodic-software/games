import assert from "node:assert/strict";
import { test } from "node:test";

import * as fc from "fast-check";

import type {
  AgentSession,
  PersonSession,
  SessionState,
  Storage,
  Stored,
} from "../../core/contracts.ts";
import { comment, reply } from "../../core/fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "../../core/fixtures/window.ts";
import type { Comment, Fact, Reply } from "../../core/generated/feedback-log.ts";
import { emptyState, isSent, merge, type State, statusOf } from "../../core/log.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import type { WaitingBatch } from "../../core/query.ts";
import { Refused } from "../../core/refused.ts";

type Item = Comment | Reply;
// Why: each turn has its own choices, so that a failing run gets short. A missing choice is the first.
type Turns = readonly (readonly number[])[];
type Session = Awaited<ReturnType<typeof openWithOneTab>>;

class Ended extends Error {}

function endingAfter(storage: Storage, steps: number): Storage {
  let left = steps;
  const step =
    <Given>(write: (given: Given) => Promise<void>) =>
    async (given: Given): Promise<void> => {
      if (left === 0) {
        throw new Ended();
      }
      left -= 1;
      await write(given);
    };
  return {
    ...storage,
    append: step(storage.append),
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
const threadsIn = ({ facts }: Pick<SessionState, "facts">) => [
  ...merge(emptyState, facts).threads.values(),
];
const itemsSeenIn = (stored: Stored): Map<string, Item> => {
  const messages = threadsIn(stored).flatMap((thread) => thread.messages);
  const sent = messages.flatMap((one) => (one.by === "person" ? [one.item] : []));
  return new Map([...sent, ...stored.unsent].map((item) => [item.id, item]));
};
const isWithdrawn = (item: Item): boolean => item["sf:status"] === "withdrawn";
const wordsOf = (item: Item): string => {
  const [first] = item.body;
  return isWithdrawn(item) ? `${item.id} withdrawn` : first && "value" in first ? first.value : "";
};
const pictureOf = (state: State): unknown[] =>
  [...state.threads]
    .map(([id, thread]) => [
      id,
      statusOf(thread),
      thread.messages.map((one) => [one.item.id, one.by === "person" && wordsOf(one.item)]),
    ])
    .toSorted(([one], [other]) => String(one).localeCompare(String(other)));

async function waitingFor(agent: AgentSession): Promise<readonly WaitingBatch[]> {
  const heard = await agent.listen(AbortSignal.abort());
  return heard.type === "batches" ? heard.batches : [];
}

class Run {
  #choices: number[] = [];
  readonly #random = (below: number): number => (this.#choices.shift() ?? 0) % below;
  readonly #storage: Storage;
  readonly #inbox = new Map<string, readonly Item[]>();
  readonly #possibleWords = new Map<string, readonly string[]>();
  #session: Session | undefined;
  #windows: (() => SessionState)[] = [];
  #written = 0;

  constructor(storage: Storage) {
    this.#storage = storage;
  }

  async play(turns: Turns): Promise<void> {
    for (const turn of turns) {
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
    const turn = this.#random(8);
    const last = shown.unsent.at(-1);
    const sent = threadsIn(shown)[this.#random(this.#written + 1)]?.comment;
    if (turn < 3) {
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

  async #drop(person: PersonSession, stored: Stored, id: string): Promise<void> {
    const sent = itemsSeenIn({ ...stored, unsent: [] }).get(id);
    await this.#expect(id, sent ? wordsOf(sent) : "", () => person.drop(id));
  }

  async #send(person: PersonSession, stored: Stored): Promise<void> {
    try {
      await person.send(stored.unsent.map(({ id }) => id));
    } catch (error) {
      if (!(error instanceof Refused)) {
        throw error;
      }
      assert.equal(error.reason, "comment-withdrawn");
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
    const replied = reply(this.#written, 0, {
      body: [{ type: "TextualBody", purpose: "replying", value: words }],
    });
    if (older) {
      return { ...older, body: replied.body };
    }
    return thread ? { ...replied, target: [thread.comment.id] } : comment(this.#written, words);
  }

  async #agentTurn({ agent }: Session): Promise<void> {
    for (const { id, items } of await waitingFor(agent)) {
      this.#inbox.set(id, items);
      if (this.#random(3) > 0) {
        await agent.acknowledge(id);
      }
    }
    const open = threadsIn(await agent.read()).find((thread) => statusOf(thread) === "received");
    if (open) {
      await agent.answer([{ comment: open.comment.id, status: "done" }]);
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

  async #answeredInACopy(): Promise<readonly Fact[]> {
    const { facts } = await this.#storage.load();
    const elsewhere = memoryStorage();
    const { agent } = await openWithOneTab({
      ...elsewhere,
      load: async () => ({ ...(await elsewhere.load()), facts }),
    });
    for (const { id } of await waitingFor(agent)) {
      await agent.acknowledge(id);
    }
    for (const {
      comment: { id },
    } of threadsIn({ facts }).filter((one) => statusOf(one) !== "withdrawn")) {
      await agent.answer([{ comment: id, status: "done" }]);
    }
    return (await agent.read()).facts;
  }

  async checkImport(later: Turns): Promise<void> {
    const there = await this.#answeredInACopy();
    await this.play(later);
    const { facts: here } = await this.#storage.load();
    const [before, both] = [merge(emptyState, here), merge(emptyState, [...here, ...there])];
    assert.deepEqual(pictureOf(merge(emptyState, [...there, ...here])), pictureOf(both));
    assert.equal(merge(both, [...there, ...here]), both, "reading it again changes nothing");
    const known = merge(emptyState, there).batches;
    for (const [id, thread] of before.threads) {
      const isNewer = thread.messages.some(
        (one) => one.by === "person" && !isWithdrawn(one.item) && !known.has(one.batch),
      );
      if (isNewer && ["sent", "received"].includes(statusOf(thread))) {
        const status = statusOf(both.threads.get(id) ?? assert.fail());
        assert.ok(["sent", "received"].includes(status), `${id} is ${status}`);
      }
    }
  }

  async neverArrived(): Promise<string[]> {
    const { person, agent } = await openWithOneTab(this.#storage);
    const { facts, unsent } = windowIn(person)();
    const state = merge(emptyState, facts);
    assert.ok(!unsent.some((item) => isSent(state, item)), "what was sent is not shown as unsent");
    await this.#send(person, windowIn(person)());
    for (const { id, items } of await waitingFor(agent)) {
      this.#inbox.set(id, items);
    }
    const received = [...this.#inbox.values()].flat();
    const versions = received.map(({ id, created, modified = created }) => `${id} ${modified}`);
    assert.equal(new Set(versions).size, versions.length, "nothing arrives twice");
    const stored = [...this.#possibleWords.values()].flatMap(([words]) => words || []);
    return stored.filter((words) => !received.some((item) => wordsOf(item) === words));
  }
}

const choices = fc.array(fc.nat(23), { minLength: 9, maxLength: 9 });
const turns = fc.array(choices, { maxLength: 20, size: "max" });

/** However a session ends, its storage has everything that was written. */
export const randomRuns = (
  place: string,
  newStorage: () => Promise<Storage>,
  numRuns: number,
): void =>
  void test(`in random runs ${place} that end between any two steps, nothing is lost or arrives twice`, async () => {
    await fc.assert(
      fc.asyncProperty(turns, turns, async (first, later) => {
        const run = new Run(await newStorage());
        await run.play(first);
        await run.checkImport(later);
        assert.deepEqual(await run.neverArrived(), []);
      }),
      // Why: the same runs each time, so that a check that passed does not fail without a change.
      { seed: 7, numRuns },
    );
  });

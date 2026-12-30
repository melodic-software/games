import assert from "node:assert/strict";
import test from "node:test";

import { newAnswer } from "./annotation.ts";
import type { Push, Snapshot, Storage, Stored } from "./contracts.ts";
import { comment, reply } from "./fixtures/conversation.ts";
import type { Comment, Reply } from "./generated/feedback-log.ts";
import { emptyState, isSent, merge, statusOf } from "./log.ts";
import { memoryStorage } from "./memory-storage.ts";
import { openSession } from "./session.ts";

type Item = Comment | Reply;
type Session = Awaited<ReturnType<typeof openSession>>;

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
    load: storage.load,
    append: step(storage.append),
    keep: step(storage.keep),
    drop: step(storage.drop),
    giveNumber: step(storage.giveNumber),
  };
}

/** Always the same numbers for a seed: https://en.wikipedia.org/wiki/Lehmer_random_number_generator */
function randomFrom(seed: number): (below: number) => number {
  let last = seed;
  return (below) => {
    last = (last * 48_271) % 2_147_483_647;
    return last % below;
  };
}

function windowFedByPushes({ person }: Session): () => Snapshot {
  let shown = person.open((push) => {
    shown = shownAfter(shown, push);
  }, new AbortController().signal);
  return () => shown;
}

function shownAfter(shown: Snapshot, push: Push): Snapshot {
  const without = (dropped: string): Item[] => shown.unsent.filter(({ id }) => id !== dropped);
  switch (push.type) {
    case "fact":
      return { ...shown, facts: [...shown.facts, push.fact] };
    case "kept":
      return { ...shown, unsent: [...without(push.item.id), push.item] };
    case "dropped":
      return { ...shown, unsent: without(push.id) };
    case "numbered":
      return { ...shown, numbers: [...shown.numbers, push.comment] };
    case "presence":
      return { ...shown, presence: push.presence };
  }
}

const byId = (one: Item, other: Item): number => one.id.localeCompare(other.id);
const sorted = (shown: Snapshot): Snapshot => ({ ...shown, unsent: shown.unsent.toSorted(byId) });
const threadsIn = ({ facts }: Pick<Snapshot, "facts">) => [
  ...merge(emptyState, facts).threads.values(),
];
const itemsSeenIn = (stored: Stored): Map<string, Item> => {
  const messages = threadsIn(stored).flatMap((thread) => thread.messages);
  const sent = messages.flatMap((one) => (one.by === "person" ? [one.item] : []));
  return new Map([...sent, ...stored.unsent].map((item) => [item.id, item]));
};
const wordsOf = ({ body: [first] }: Item): string => (first && "value" in first ? first.value : "");

class Run {
  readonly #random: (below: number) => number;
  readonly #storage = memoryStorage();
  readonly #inbox = new Map<string, readonly Item[]>();
  readonly #possibleWords = new Map<string, readonly string[]>();
  #session: Session | undefined;
  #written = 0;

  constructor(seed: number) {
    this.#random = randomFrom(seed);
  }

  async play(turns: number): Promise<void> {
    let windows: (() => Snapshot)[] = [];
    for (let turn = 0; turn < turns; turn += 1) {
      try {
        if (!this.#session) {
          this.#session = await openSession(endingAfter(this.#storage, this.#random(12)));
          windows = [windowFedByPushes(this.#session), windowFedByPushes(this.#session)];
        }
        const shown = windows[this.#random(2)] ?? assert.fail();
        await (this.#random(3) === 0
          ? this.#agentTurn(this.#session)
          : this.#personTurn(this.#session, shown()));
      } catch (error) {
        assert.ok(error instanceof Ended, String(error));
        this.#session = undefined;
      }
      await this.#checkStored();
      for (const shown of this.#session ? windows : []) {
        assert.deepEqual(
          sorted(shown()),
          sorted(windowFedByPushes(this.#session ?? assert.fail())()),
        );
      }
    }
  }

  async #personTurn({ person }: Session, shown: Snapshot): Promise<void> {
    if (this.#random(3) === 0) {
      await person.send(shown.unsent.map(({ id }) => id));
      return;
    }
    const item = this.#nextItem(shown);
    const before = this.#possibleWords.get(item.id) ?? [""];
    this.#possibleWords.set(item.id, [...before, wordsOf(item)]);
    await person.keep(item);
    this.#possibleWords.set(item.id, [wordsOf(item)]);
  }

  #nextItem(shown: Snapshot): Item {
    this.#written += 1;
    const words = `words ${this.#written}`;
    const older = [...itemsSeenIn(shown).values()][this.#random(this.#written)];
    const thread = threadsIn(shown)[this.#random(this.#written)];
    if (older?.motivation === "commenting") {
      return { ...older, body: comment(0, words).body };
    }
    const { body } = newAnswer({ comment: "", status: "question", words });
    const replied = reply(this.#written, 0, { body: body as Reply["body"] });
    if (older) {
      return { ...older, body: replied.body };
    }
    return thread ? { ...replied, target: [thread.comment.id] } : comment(this.#written, words);
  }

  async #agentTurn({ agent }: Session): Promise<void> {
    const heard = await agent.listen(AbortSignal.abort());
    for (const { id, items } of heard.type === "batches" ? heard.batches : []) {
      this.#inbox.set(id, items);
      if (this.#random(3) > 0) {
        await agent.acknowledge(id);
      }
    }
    const open = threadsIn(agent.read()).find((thread) => statusOf(thread) === "received");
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

  async neverArrived(): Promise<string[]> {
    const { person, agent } = await openSession(this.#storage);
    const { facts, unsent } = person.open(() => undefined, AbortSignal.abort());
    const state = merge(emptyState, facts);
    assert.ok(!unsent.some((item) => isSent(state, item)), "what was sent is not shown as unsent");
    await person.send(unsent.map(({ id }) => id));
    const heard = await agent.listen(AbortSignal.abort());
    for (const { id, items } of heard.type === "batches" ? heard.batches : []) {
      this.#inbox.set(id, items);
    }
    const received = [...this.#inbox.values()].flat();
    const versions = received.map(({ id, created, modified = created }) => `${id} ${modified}`);
    assert.equal(new Set(versions).size, versions.length, "nothing arrives twice");
    const stored = [...this.#possibleWords.values()].flatMap(([words]) => words || []);
    return stored.filter((words) => !received.some((item) => wordsOf(item) === words));
  }
}

test("in 200 random runs that end between any two steps, nothing is lost or arrives twice", async () => {
  for (let seed = 1; seed <= 200; seed += 1) {
    const run = new Run(seed);
    await run.play(40);
    assert.deepEqual(await run.neverArrived(), []);
  }
});

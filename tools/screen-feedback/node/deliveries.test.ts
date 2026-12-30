import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";

import { intake } from "../browser/deliveries/intake.ts";
import { indexedDbStorage } from "../browser/storage/indexed-db.ts";
import type { PersonSession, Storage } from "../core/contracts.ts";
import { type Deliveries, openDeliveries } from "../core/deliver.ts";
import { comment, id, reply, target, withdrawn } from "../core/fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "../core/fixtures/window.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { type Fault, faults, type SmallService, smallService } from "./fixtures/small-service.ts";

const { fetch } = globalThis;
let service: SmallService;
const onTheirWay = new Set<string>();
let meetings = 0;
beforeEach(() => {
  service = smallService();
  globalThis.fetch = async (_address, init) => {
    const body = String(init?.body);
    // Why: the real service can count two requests with one id that arrive at the same moment.
    meetings += Number(onTheirWay.has(body));
    onTheirWay.add(body);
    await setImmediate();
    const answer = service.answer(body);
    await setImmediate();
    onTheirWay.delete(body);
    if (!answer) {
      throw new TypeError("The network failed.");
    }
    return new Response(answer.body, answer);
  };
});
afterEach(() => {
  globalThis.fetch = fetch;
});

async function openWindow(storage: Storage, name = "delivery") {
  const { person, agent } = await openWithOneTab(storage, { itemsInBatch: 1 });
  let now: Deliveries | undefined;
  const deliveries = openDeliveries({
    agent,
    delivery: intake({
      endpoint: "http://service/v1/intake",
      repository: "example/app",
      target: 12,
    }),
    alone: async (act) => navigator.locks.request(name, act),
    changed: (next) => {
      now = next;
    },
  });
  const { deliver, tryAgain } = deliveries;
  return { person, shown: windowIn(person), deliver, tryAgain, now: () => now };
}
const sendAll = (person: PersonSession, shown: ReturnType<typeof windowIn>): Promise<void> =>
  person.send(shown().unsent.map((item) => item.id));
const firstLines = (): string[] =>
  service.entries.map(({ message }) => message.split("\n")[0] ?? "");

test("of four comments each arrives once, also when the answer to the second is lost", async () => {
  const { person, shown, deliver, now } = await openWindow(memoryStorage());
  for (const number of [1, 2, 3, 4]) {
    await person.keep(comment(number, `Words ${number}`));
  }
  await sendAll(person, shown);
  service.faults.push(...([undefined, "lost-answer"] as Fault[]));
  await deliver();
  assert.deepEqual(now(), { isSending: false, refused: [], trouble: { is: "unknown" } });
  await deliver();
  assert.deepEqual(now(), { isSending: false, refused: [] });
  assert.deepEqual(firstLines(), ["Words 1", "Words 2", "Words 3", "Words 4"]);
});

test("a comment that the service refuses does not hold up the others, and goes out when it is changed", async () => {
  const { person, shown, deliver, tryAgain, now } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Bad"));
  await person.keep(comment(2, "Good"));
  await sendAll(person, shown);
  service.faults.push("refused");
  await deliver();
  await deliver();
  assert.deepEqual([firstLines(), now()?.refused.length], [["Good"], 1]);
  await person.keep(comment(1, "Better"));
  await sendAll(person, shown);
  await deliver();
  assert.deepEqual([firstLines(), now()?.refused], [["Good", "Better"], []]);

  await person.keep(comment(3, "Again"));
  await sendAll(person, shown);
  service.faults.push("refused");
  await deliver();
  await tryAgain();
  assert.deepEqual([firstLines().at(-1), now()?.refused], ["Again", []]);
});

test("the person hears why a comment still waits", async () => {
  for (const [fault, trouble] of [
    ["page", /^unknown$/],
    ["denied", /^denied$/],
    ["full", /^full \d{4}-/],
  ] as const) {
    const { person, shown, deliver, now } = await openWindow(memoryStorage());
    await person.keep(comment(1, "Wider"));
    await sendAll(person, shown);
    service.faults.push(fault);
    await deliver();
    const told = now()?.trouble;
    assert.match([told?.is, told?.is === "full" && told.until].filter(Boolean).join(" "), trouble);
  }
});

test("the service gets the words first, and then what they are about", async () => {
  const { person, shown, deliver } = await openWindow(memoryStorage());
  const window = { width: 1280, height: 800, pixelRatio: 1 };
  const state = {
    type: "TimeState",
    id: id(50),
    sourceDate: "2026-12-30T12:00:00.000Z",
    "sf:snapshot": { address: "https://example.org/", version: "3f2a91c", window },
  } as const;
  const source = "https://example.org/bays/größe|1?sort=a b";
  const marked = comment(1, "Wider", { target: [{ ...target(31), source, state }] });
  const steps = [marked, reply(2, 1), { ...marked, ...withdrawn }];
  for (const item of steps) {
    await person.keep(item);
    await sendAll(person, shown);
  }
  await deliver();
  assert.deepEqual(
    service.entries.map(({ message, pagePath, viewport }) => [message, pagePath, viewport]),
    [
      ["Which one?\n\nReply 000000000002 to comment 000000000001", undefined, undefined],
      [
        "Wider\n\nComment 000000000001\nThe person has withdrawn this.\nAbout: #target-31\nVersion: 3f2a91c",
        "/bays/gr%C3%B6%C3%9Fe%7C1?sort=a%20b",
        "1280x800",
      ],
    ],
  );
  const ids = service.entries.map((entry) => entry.id);
  assert.ok(ids.every((one) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(one)));
});

type Window = Awaited<ReturnType<typeof openWindow>> & { readonly close: () => void };
interface Step {
  readonly window: number;
  readonly act: "write" | "change" | "send" | "leave" | "try again";
  readonly fault: Fault | null;
  readonly isWaitedFor: boolean;
}
const step: fc.Arbitrary<Step> = fc.record({
  window: fc.nat(1),
  act: fc.constantFrom("write", "change", "send", "leave", "try again"),
  fault: fc.option(fc.constantFrom(...faults)),
  isWaitedFor: fc.boolean(),
});

class TwoWindows {
  static #places = 0;
  readonly #place: string;
  readonly #windows = new Map<number, Window>();
  readonly #lastWords = new Map<number, string>();

  constructor() {
    TwoWindows.#places += 1;
    this.#place = `shared ${TwoWindows.#places}`;
  }
  async #windowAt(index: number): Promise<Window> {
    const known = this.#windows.get(index);
    if (known) {
      return known;
    }
    const storage = await indexedDbStorage(this.#place);
    const opened = await openWindow(storage, `${this.#place} delivery`);
    const window = { ...opened, close: () => storage[Symbol.dispose]() };
    this.#windows.set(index, window);
    return window;
  }
  #leave(index: number): void {
    this.#windows.get(index)?.close();
    this.#windows.delete(index);
  }
  async #write({ person }: Window, number: number): Promise<void> {
    const words = `${number}, after "${this.#lastWords.get(number) ?? ""}"`;
    await person.keep(comment(number, words));
    this.#lastWords.set(number, words);
  }
  async take({ window: index, act, fault, isWaitedFor }: Step): Promise<void> {
    if (act === "leave") {
      this.#leave(index);
      return;
    }
    const window = await this.#windowAt(index);
    if (fault) {
      service.faults.push(fault);
    }
    if (act === "write" || this.#lastWords.size === 0) {
      await this.#write(window, this.#lastWords.size + 1);
    } else if (act === "change") {
      await this.#write(window, this.#lastWords.size);
    } else {
      await sendAll(window.person, window.shown);
      const done = act === "send" ? window.deliver() : window.tryAgain();
      await (isWaitedFor && done);
    }
  }
  async comeBack(): Promise<readonly string[]> {
    this.#leave(0);
    this.#leave(1);
    service.faults.length = 0;
    const { person, shown, deliver, now, close } = await this.#windowAt(0);
    await sendAll(person, shown);
    await deliver();
    close();
    assert.deepEqual(now(), { isSending: false, refused: [] });
    return [...this.#lastWords.values()];
  }
}

test("in random runs with two windows, lost answers and pages that close, each comment arrives once", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(step, { maxLength: 25, size: "max" }), async (steps) => {
      service = smallService();
      const run = new TwoWindows();
      for (const one of steps) {
        await run.take(one);
      }
      const written = await run.comeBack();
      const arrived = firstLines();
      assert.equal(new Set(arrived).size, arrived.length, "nothing arrives twice");
      const lost = written.filter((words) => !arrived.includes(words));
      assert.deepEqual(lost, [], "nothing is lost");
      assert.equal(meetings, 0, "no two windows send the same one at once");
    }),
    { seed: 7, numRuns: 200 },
  );
});

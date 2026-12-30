import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";

import { intake, patienceMilliseconds } from "../browser/deliveries/intake.ts";
import { indexedDbStorage } from "../browser/storage/indexed-db.ts";
import { onTheWayIn } from "../browser/storage/on-the-way.ts";
import type { PersonSession, Storage } from "../core/contracts.ts";
import { type Deliveries, type OnTheWay, openDeliveries } from "../core/deliver.ts";
import { comment, id, reply, target, withdrawn } from "../core/fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "../core/fixtures/window.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { type Fault, faults, type SmallService, smallService } from "./fixtures/small-service.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const { fetch } = globalThis;
let service: SmallService;
const onTheirWay = new Set<string>();
const asked = new Set<string>();
const kept = new Map<string, string>();
globalThis.localStorage = {
  getItem: (key: string) => kept.get(key) ?? null,
  setItem: (key: string, text: string) => void kept.set(key, text),
  removeItem: (key: string) => void kept.delete(key),
} as Storage & typeof localStorage;
let meetings = 0;
let requests = 0;
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  requests = 0;
  kept.clear();
  service = smallService();
  globalThis.fetch = async (_address, init) => {
    const body = String(init?.body);
    requests += 1;
    asked.add(body);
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
  mock.timers.reset();
  meetings = 0;
  globalThis.fetch = fetch;
});

async function openWindow(storage: Storage, name = "delivery") {
  let isGone = false;
  const all = onTheWayIn(name, patienceMilliseconds);
  // Why: a page that is gone notes nothing more, but its requests go on.
  const onTheWay: OnTheWay = {
    until: all.until,
    begin: (batch) => isGone || all.begin(batch),
    end: (batch) => isGone || all.end(batch),
  };
  const whileHere =
    <Given>(write: (given: Given) => Promise<void>) =>
    async (given: Given): Promise<void> => {
      if (isGone) {
        throw new Error("The page is gone.");
      }
      await write(given);
    };
  const own = {
    ...storage,
    append: whileHere(storage.append),
    keep: whileHere(storage.keep),
    drop: whileHere(storage.drop),
    giveNumber: whileHere(storage.giveNumber),
  };
  const { person, agent } = await openWithOneTab(own, { itemsInBatch: 1 });
  let now: Deliveries | undefined;
  const { deliver, tryAgain, sendBeforeLeaving } = openDeliveries({
    agent,
    delivery: intake({
      endpoint: "http://service/v1/intake",
      repository: "example/app",
      target: 12,
    }),
    onTheWay,
    alone: async (act) => navigator.locks.request(name, act),
    changed: (next) => {
      now = next;
    },
  });
  return {
    deliver,
    tryAgain,
    sendBeforeLeaving,
    person,
    shown: windowIn(person),
    now: () => now,
    end(): void {
      sendBeforeLeaving();
      isGone = true;
    },
  };
}
const sendAll = (person: PersonSession, shown: ReturnType<typeof windowIn>): Promise<void> =>
  person.send(shown().unsent.map((item) => item.id));
let visits = 0;
async function stepsOf(count: number): Promise<void> {
  for (let at = 0; at < count; at += 1) {
    await setImmediate();
  }
}
// Why: no request takes longer than a page waits for it.
async function answersCome(): Promise<void> {
  while (onTheirWay.size > 0) {
    await setImmediate();
  }
}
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

test("many calls at once send a comment that the service does not take only once", async () => {
  const { person, shown, deliver } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await sendAll(person, shown);
  service.faults.push("page", "page", "page");
  await Promise.all([deliver(), deliver(), deliver()]);
  assert.equal(requests, 1);
});

test("what the service has no room for goes out by itself at the time that it named, and not before", async () => {
  const { person, shown, deliver, tryAgain } = await openWindow(memoryStorage());
  for (const number of [1, 2, 3]) {
    await person.keep(comment(number, `Words ${number}`));
  }
  await sendAll(person, shown);
  service.faults.push("full");
  await deliver();
  await deliver();
  await tryAgain();
  mock.timers.tick(59_999);
  await setImmediate();
  assert.deepEqual([requests, firstLines()], [1, []]);
  mock.timers.tick(1);
  const all = ["Words 1", "Words 2", "Words 3"];
  assert.deepEqual(await valueAtLast(async () => firstLines(), all), all);
});

test("the service can name the time in seconds or as a date, also when it is only busy", async () => {
  const soon = new Date(Date.now() + 90_000).toISOString();
  // Why: such a date has whole seconds.
  const date = new Date(soon.replace(/\.\d+/, ""));
  const { send } = intake({ endpoint: "http://service/", repository: "example/app" });
  for (const [status, said, arrival] of [
    [429, "90", { is: "full", until: soon }],
    [429, date.toUTCString(), { is: "full", until: date.toISOString() }],
    [429, "soon", { is: "full" }],
    [503, "90", { is: "full", until: soon }],
    [503, "", { is: "unknown" }],
  ] as const) {
    globalThis.fetch = async () =>
      new Response("{}", { status, headers: said ? { "retry-after": said } : {} });
    const batch = { id: id(9), created: soon, items: [comment(1, "Wider")] } as const;
    assert.deepEqual(await send({ ...batch, items: [...batch.items] }), arrival);
  }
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
  const source = "https://example.org/bays/größe|1?sort=a b&off=50%&from=/../";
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
        "/bays/gr%C3%B6%C3%9Fe%7C1?sort=a%20b&off=50%25&from=/%2E%2E/",
        "1280x800",
      ],
    ],
  );
  const ids = service.entries.map((entry) => entry.id);
  assert.ok(ids.every((one) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(one)));
});

test("a page that is left sends all that waits at once, and the next visit counts nothing twice", async () => {
  await fc.assert(
    fc.asyncProperty(
      fc.integer({ min: 1, max: 6 }),
      fc.nat(60),
      fc.nat(30),
      fc.array(fc.option(fc.constantFrom(...faults)), { maxLength: 6 }),
      async (count, stepsBeforeClosing, stepsBeforeNextVisit, given) => {
        service = smallService();
        service.faults.push(...(given as Fault[]));
        kept.clear();
        asked.clear();
        visits += 1;
        const place = `visit ${visits}`;
        const words = Array.from({ length: count }, (_, index) => `Words ${index + 1}`);
        const storage = await indexedDbStorage(place);
        const first = await openWindow(storage, `${place} delivery`);
        for (const [index, said] of words.entries()) {
          await first.person.keep(comment(index + 1, said));
        }
        let isSent = false;
        void sendAll(first.person, first.shown).then(
          () => {
            isSent = true;
            return first.deliver();
          },
          () => undefined,
        );
        await stepsOf(stepsBeforeClosing);
        first.end();
        if (isSent && given.every((fault) => fault === null)) {
          assert.equal(asked.size, count, "nothing waits for the next visit");
        }
        await stepsOf(stepsBeforeNextVisit);

        const storageOfNext = await indexedDbStorage(place);
        const second = await openWindow(storageOfNext, `${place} delivery`);
        await second.deliver();
        await answersCome();
        service.faults.length = 0;
        mock.timers.tick(patienceMilliseconds * 2);
        await sendAll(second.person, second.shown);
        await second.tryAgain();
        assert.equal(service.entries.length, count, "none arrives twice");
        assert.deepEqual(new Set(firstLines()), new Set(words), "all arrive");
        assert.equal(meetings, 0, "none is sent while it is still on its way");
        assert.deepEqual(second.now(), { isSending: false, refused: [] });
        storage[Symbol.dispose]();
        storageOfNext[Symbol.dispose]();
      },
    ),
    { seed: 7, numRuns: 300 },
  );
});

test("what is on its way together with a page that is left stays below the limit of browsers", async () => {
  const { person, shown, deliver, end } = await openWindow(memoryStorage());
  // Why: each of these letters takes three bytes.
  for (const [index, letters] of [3900, 3900, 3900, 3900, 3900, 3900, 100].entries()) {
    await person.keep(comment(index + 1, `${index + 1}${"€".repeat(letters)}`));
  }
  await sendAll(person, shown);
  service.faults.push("page");
  await deliver();
  requests = 0;
  end();
  await stepsOf(5);
  assert.deepEqual(
    [requests, firstLines().map(([number]) => number)],
    [6, ["1", "2", "3", "4", "5", "7"]],
  );
});

test("what a page that is gone had sent goes out again by itself when no answer can come any more", async () => {
  const storage = memoryStorage();
  const first = await openWindow(storage);
  await first.person.keep(comment(1, "Wider"));
  await sendAll(first.person, first.shown);
  service.faults.push("lost-request");
  first.end();
  const next = await openWindow(storage);
  await next.deliver();
  await answersCome();
  assert.deepEqual([requests, next.now()], [1, { isSending: true, refused: [] }]);
  mock.timers.tick(patienceMilliseconds);
  assert.deepEqual(await valueAtLast(async () => firstLines(), ["Wider"]), ["Wider"]);
});

test("a page that comes back into view knows all answers that came meanwhile", async () => {
  const { person, shown, deliver, sendBeforeLeaving, now } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await person.keep(comment(2, "Greener"));
  await sendAll(person, shown);
  service.faults.push("page", "full");
  sendBeforeLeaving();
  await deliver();
  assert.equal(now()?.trouble?.is, "full");
  mock.timers.tick(60_000);
  const all = ["Wider", "Greener"];
  assert.deepEqual(await valueAtLast(async () => firstLines(), all), all);
});

test("a page that is left sends nothing to a service that has just asked to wait", async () => {
  const { person, shown, deliver, end } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await sendAll(person, shown);
  service.faults.push("full");
  await deliver();
  end();
  await stepsOf(5);
  assert.equal(requests, 1);
});

type Window = Awaited<ReturnType<typeof openWindow>> & { readonly close: () => void };
interface Step {
  readonly window: number;
  readonly act: "write" | "change" | "send" | "hide" | "leave" | "try again" | "wait";
  readonly fault: Fault | null;
  readonly isWaitedFor: boolean;
}
const step: fc.Arbitrary<Step> = fc.record({
  window: fc.nat(1),
  act: fc.constantFrom("write", "change", "send", "hide", "leave", "try again", "wait"),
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
    const close = (): void => {
      opened.end();
      storage[Symbol.dispose]();
    };
    const window = { ...opened, close };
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
    if (act === "wait") {
      await answersCome();
      // Why: until then a service that is full gets nothing.
      mock.timers.tick(60_000);
      return;
    }
    if (act === "hide") {
      this.#windows.get(index)?.sendBeforeLeaving();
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
    await answersCome();
    // Why: what the pages before it had sent can still get an answer until then.
    mock.timers.tick(patienceMilliseconds);
    await deliver();
    close();
    assert.deepEqual(now(), { isSending: false, refused: [] });
    return [...this.#lastWords.values()];
  }
}

test("in random runs with two windows, lost answers, pages that close and a full service, each comment arrives once", async () => {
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

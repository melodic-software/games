import "fake-indexeddb/auto";

import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";
import { setImmediate } from "node:timers/promises";

import * as fc from "fast-check";

import type { Attach } from "../browser/deliveries/attach.ts";
import { intake } from "../browser/deliveries/intake.ts";
import { indexedDbStorage } from "../browser/storage/indexed-db.ts";
import { onTheWayIn, partedIn } from "../browser/storage/on-the-way.ts";
import { withKind } from "../core/comment-kind.ts";
import type { PersonSession, Storage } from "../core/contracts.ts";
import {
  type Arrival,
  type Deliveries,
  type Delivery,
  type OnTheWay,
  openDeliveries,
  patienceMilliseconds,
} from "../core/deliver.ts";
import { picturesOf } from "../core/files.ts";
import {
  cards,
  comment,
  id,
  page,
  reply,
  response,
  snapshot,
  target,
  withdrawn,
} from "../core/fixtures/conversation.ts";
import { openWithOneTab, windowIn } from "../core/fixtures/window.ts";
import type { Comment } from "../core/generated/feedback-log.ts";
import { memoryStorage } from "../core/memory-storage.ts";
import { withSuggestedEdit } from "../core/suggested-edit.ts";
import { withValueChanges } from "../core/value-changes.ts";
import { type Fault, faults, type SmallService, smallService } from "./fixtures/small-service.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const daySeconds = 86_400;
// https://fetch.spec.whatwg.org/#http-network-or-cache-fetch
const mostBytesOfBrowsers = 65_536;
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
let endpoint = "";
let testsBegun = 0;
beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.now() });
  requests = 0;
  kept.clear();
  service = smallService();
  testsBegun += 1;
  endpoint = `http://service-${testsBegun}/v1/intake`;
  globalThis.fetch = async (url, init) => {
    if (url !== endpoint) {
      throw new TypeError("The service of an earlier test is gone.");
    }
    const { answer: answerNow } = service;
    const body = String(init?.body);
    const { id: name } = JSON.parse(body) as { id: string };
    requests += 1;
    asked.add(name);
    meetings += Number(onTheirWay.has(name));
    onTheirWay.add(name);
    await setImmediate();
    const answer = answerNow(body);
    await setImmediate();
    onTheirWay.delete(name);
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

async function openWindow(storage: Storage, name = "delivery", ownDelivery?: Delivery) {
  let isGone = false;
  const all = onTheWayIn(name, patienceMilliseconds);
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
  const { person, agent } = await openWithOneTab(own, {
    itemsInBatch: 1,
    keepsFiles: "until-taken",
  });
  let now: Deliveries | undefined;
  const { deliver, tryAgain, sendBeforeLeaving } = openDeliveries({
    agent,
    delivery:
      (ownDelivery && {
        ...ownDelivery,
        async send(...given) {
          if (isGone) {
            throw new Error("The page is gone.");
          }
          return ownDelivery.send(...given);
        },
      }) ??
      intake(
        { endpoint, repository: "example/app", kind: "issue", issueNumber: 12 },
        {
          attach: async (item) => {
            const attached = await attach(item);
            if (isGone) {
              throw new Error("The page is gone.");
            }
            return attached;
          },
          parted: partedIn(name),
        },
      ),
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
    request: agent.request,
    hearNews: agent.read,
    shown: windowIn(person),
    now: () => now,
    end(): void {
      sendBeforeLeaving();
      isGone = true;
    },
  };
}
const sendAll = (
  person: Pick<PersonSession, "send">,
  shown: ReturnType<typeof windowIn>,
): Promise<void> => person.send(shown().drafts.map((item) => item.id));
const marked = (number: number, words: string) =>
  comment(number, words, {
    target: [
      {
        ...target(number + 30),
        state: {
          type: "TimeState",
          id: id(number + 50),
          sourceDate: "2026-12-30T12:00:00.000Z",
          "sf:marked": id(number + 70),
          "sf:snapshot": {
            url: "https://example.org/parcels",
            viewport: { width: 1280, height: 800, pixelRatio: 1 },
          },
        },
      },
    ],
  });
const onePixel =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const attach: Attach = async (item) => {
  await setImmediate();
  const attachments = picturesOf(item).map(({ id: file, format }) => ({
    filename: `${file.slice(-2)}.png`,
    mimeType: format,
    bytesBase64: onePixel,
  }));
  return { attachments, leftOut: 0 };
};
const picturesThatCame = (): string[] =>
  service.entries.flatMap(({ attachments = [] }) => attachments.map(({ filename }) => filename));
let visits = 0;
async function stepsOf(count: number): Promise<void> {
  for (let at = 0; at < count; at += 1) {
    await setImmediate();
  }
}
async function answersCome(): Promise<void> {
  while (onTheirWay.size > 0) {
    await setImmediate();
  }
}
const firstLines = (): string[] =>
  service.entries
    .filter((entry) => !entry.id.endsWith("-pictures"))
    .map(({ message }) => message.split("\n")[0] ?? "");

test("of four comments each arrives once, also when the answer to the second is lost", async () => {
  const { person, shown, deliver, now } = await openWindow(memoryStorage());
  for (const number of [1, 2, 3, 4]) {
    await person.keep(comment(number, `Words ${number}`));
  }
  await sendAll(person, shown);
  service.faults.push(...([undefined, "lost-answer"] as Fault[]));
  await deliver();
  assert.deepEqual(now(), {
    isSending: false,
    refused: [],
    incomplete: [],
    trouble: { status: "unknown" },
  });
  await deliver();
  assert.deepEqual(now(), { isSending: false, refused: [], incomplete: [] });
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
  service.faults.push("rate-limited");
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
  const date = new Date(soon.replace(/\.\d+/, ""));
  const { send } = intake(
    { endpoint: "http://service/", repository: "example/app", kind: "new-issue" },
    { attach, parted: partedIn("times") },
  );
  for (const [status, said, arrival] of [
    [429, "90", { status: "rate-limited", retryAfter: soon }],
    [429, date.toUTCString(), { status: "rate-limited", retryAfter: date.toISOString() }],
    [429, "soon", { status: "rate-limited" }],
    [503, "90", { status: "rate-limited", retryAfter: soon }],
    [503, "", { status: "unknown" }],
  ] as const) {
    globalThis.fetch = async () =>
      new Response("{}", { status, headers: said ? { "retry-after": said } : {} });
    assert.deepEqual(await send({ id: id(9), item: comment(1, "Wider") }, false), arrival);
  }
});

test("each refusal of the service is told as what it is", async () => {
  const { send } = intake(
    { endpoint: "http://service/", repository: "example/app", kind: "new-issue" },
    { attach, parted: partedIn("refusals") },
  );
  for (const [status, told] of [
    [400, "refused"],
    [401, "unauthorized"],
    [403, "unauthorized"],
    [404, "unknown"],
    [413, "refused"],
    [422, "refused"],
    [500, "unknown"],
  ] as const) {
    globalThis.fetch = async () => new Response("{}", { status });
    const arrival = await send({ id: id(9), item: comment(1, "Wider") }, false);
    assert.deepEqual(arrival, { status: told }, String(status));
  }
});

test("a picture that is too large for the service holds up neither its words nor the next comment", async () => {
  const { fetch: usual } = globalThis;
  globalThis.fetch = async (url, init) =>
    String(init?.body).includes('"attachments"')
      ? new Response("{}", { status: 413 })
      : usual(url, init);
  const { person, shown, deliver, now } = await openWindow(memoryStorage());
  await person.keep(marked(1, "Wider"));
  await person.keep(comment(2, "Greener"));
  await sendAll(person, shown);
  await deliver();
  assert.deepEqual(firstLines(), ["Wider", "Greener"]);
  assert.match(service.entries[0]?.message ?? "", /\nPictures that are missing here: 1$/);
  assert.equal(now()?.incomplete.length, 1);
});

test("a service that never answers is given up in time, and the next try sends the comment once", async (t) => {
  const { fetch: usual } = globalThis;
  const isOver = new AbortController();
  const timeout = t.mock.method(AbortSignal, "timeout", () => isOver.signal);
  globalThis.fetch = (_url, init) =>
    new Promise((_, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("Given up.")));
    });
  const { person, shown, deliver, now } = await openWindow(memoryStorage(), "silent");
  await person.keep(comment(1, "Wider"));
  await sendAll(person, shown);
  void deliver();
  await stepsOf(50);
  assert.equal(now()?.isSending, true);
  isOver.abort();
  await stepsOf(50);
  assert.deepEqual(now()?.trouble, { status: "unknown" });
  assert.deepEqual(timeout.mock.calls[0]?.arguments, [patienceMilliseconds]);
  globalThis.fetch = usual;
  await deliver();
  assert.deepEqual([firstLines(), requests], [["Wider"], 1]);
});

test("a browser that keeps a wait in 32 bits is not woken again and again by a long one", async () => {
  const { setTimeout: wait } = globalThis;
  const longestWait = 2 ** 31 - 1;
  let waits = 0;
  globalThis.setTimeout = ((act: () => void, milliseconds: number) => {
    waits += 1;
    return wait(act, milliseconds > longestWait ? 1 : milliseconds);
  }) as typeof setTimeout;
  const { fetch: usual } = globalThis;
  globalThis.fetch = async () =>
    new Response("{}", { status: 429, headers: { "retry-after": String(30 * daySeconds) } });
  const { person, shown, deliver } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await sendAll(person, shown);
  await deliver();
  globalThis.fetch = usual;
  for (let day = 1; day < 30; day += 1) {
    mock.timers.tick(daySeconds * 1000);
    await stepsOf(50);
  }
  assert.deepEqual([waits, requests], [2, 0]);
  mock.timers.tick(daySeconds * 1000);
  await valueAtLast(async () => firstLines(), ["Wider"]);
});

test("the person hears why a comment still waits", async () => {
  for (const [fault, trouble] of [
    ["page", /^unknown$/],
    ["unauthorized", /^unauthorized$/],
    ["rate-limited", /^rate-limited \d{4}-/],
  ] as const) {
    const { person, shown, deliver, now } = await openWindow(memoryStorage());
    await person.keep(comment(1, "Wider"));
    await sendAll(person, shown);
    service.faults.push(fault);
    await deliver();
    const told = now()?.trouble;
    assert.match(
      [told?.status, told?.status === "rate-limited" && told.retryAfter].filter(Boolean).join(" "),
      trouble,
    );
  }
});

test("the pictures of a comment go with it, and a service that takes none gets the words", async () => {
  const { person, shown, deliver, now } = await openWindow(memoryStorage());
  await person.keep(marked(1, "Wider"));
  await sendAll(person, shown);
  await deliver();
  assert.deepEqual([firstLines(), picturesThatCame()], [["Wider"], ["71.png"]]);
  assert.deepEqual(now()?.incomplete, []);
  service.takes.pictures = false;
  await person.keep(marked(2, "Greener"));
  await sendAll(person, shown);
  await deliver();
  assert.deepEqual(firstLines(), ["Wider", "Greener"]);
  assert.match(service.entries.at(-1)?.message ?? "", /\nPictures that are missing here: 1$/);
  assert.equal(now()?.incomplete.length, 1);
});

const partlySeen = (number: number, words: string): Comment => {
  const whole = marked(number, words);
  const state = { ...snapshot(number + 60), "sf:noScreenshot": "private" } as const;
  return { ...whole, target: [...whole.target, { ...target(number + 40), state }] };
};
for (const [how, pictures, missing] of [
  ["that takes pictures", true, 1],
  ["that takes none", false, 2],
] as const) {
  test(`a service ${how} is told how many are missing, and so is the person`, async () => {
    const { person, shown, deliver, now } = await openWindow(memoryStorage());
    service.takes.pictures = pictures;
    await person.keep(partlySeen(1, "Wider"));
    await sendAll(person, shown);
    await deliver();
    assert.deepEqual([firstLines(), picturesThatCame().length], [["Wider"], Number(pictures)]);
    const [{ message } = assert.fail("Nothing came.")] = service.entries;
    assert.ok(message.endsWith(`\nPictures that are missing here: ${missing}`), message);
    assert.equal(now()?.incomplete.length, 1);
  });
}

test("the pictures that follow a page that was left say how many are missing", async () => {
  const storage = memoryStorage();
  const first = await openWindow(storage);
  await first.person.keep(partlySeen(1, "Wider"));
  await sendAll(first.person, first.shown);
  service.faults.push("lost-answer");
  first.end();
  await answersCome();
  const next = await openWindow(storage);
  mock.timers.tick(patienceMilliseconds);
  await next.deliver();
  assert.deepEqual([firstLines(), picturesThatCame()], [["Wider"], ["71.png"]]);
  const { message = "" } = service.entries.at(-1) ?? {};
  assert.match(message, /^Pictures for .*\nPictures that are missing here: 1$/);
  assert.equal(next.now()?.incomplete.length, 1);
});

test("the words of a page that is left go out at once, and the next visit sends the pictures", async () => {
  const storage = memoryStorage();
  const first = await openWindow(storage);
  await first.person.keep(marked(1, "Wider"));
  await sendAll(first.person, first.shown);
  service.faults.push("lost-answer");
  first.end();
  await answersCome();
  assert.deepEqual([firstLines(), picturesThatCame()], [["Wider"], []]);
  const next = await openWindow(storage);
  mock.timers.tick(patienceMilliseconds);
  await next.deliver();
  assert.deepEqual([firstLines(), picturesThatCame()], [["Wider"], ["71.png"]]);
  assert.match(service.entries.at(-1)?.message ?? "", /^Pictures for comment 000000000001$/);
});

test("a browser keeps the files only of what still waits", async () => {
  const storage = memoryStorage();
  const { person, shown, deliver } = await openWindow(storage);
  await person.keep(marked(1, "Wider"));
  await sendAll(person, shown);
  await deliver();
  await person.keep(marked(2, "Greener"));
  await sendAll(person, shown);
  await person.keep(marked(3, "Rounder"));
  let kept: readonly string[] = [];
  const keepOnlyFiles = async (named: ReadonlySet<string>): Promise<void> => {
    kept = [...named];
  };
  await openWindow({ ...storage, keepOnlyFiles });
  assert.deepEqual(kept, [id(72), id(73)]);
});

test("the service gets the words first, and then what they are about", async () => {
  const { person, shown, deliver } = await openWindow(memoryStorage());
  const viewport = { width: 1280, height: 800, pixelRatio: 1 };
  const state = {
    type: "TimeState",
    id: id(50),
    sourceDate: "2026-12-30T12:00:00.000Z",
    "sf:snapshot": { url: "https://example.org/", version: "3f2a91c", viewport },
    "sf:noScreenshot": "failed",
  } as const;
  const source = "https://example.org/bays/größe|1/50%?sort=a b&off=50%&from/../=1";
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
        "Wider\n\nComment 000000000001\nThe person has withdrawn this.\nAbout: #target-31\nVersion: 3f2a91c\nPictures that are missing here: 1",
        "/bays/gr%C3%B6%C3%9Fe%7C1/50%25?sort=hidden&off=hidden&from/%2E%2E/=hidden",
        "1280x800",
      ],
    ],
  );
  const ids = service.entries.map((entry) => entry.id);
  assert.ok(ids.every((one) => /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(one)));
});

test("the service gets what the page and the browser say about themselves", async () => {
  const { person, shown, deliver } = await openWindow(memoryStorage());
  const state = {
    type: "TimeState",
    id: id(50),
    sourceDate: "2026-12-30T12:00:00.000Z",
    "sf:snapshot": {
      url: "https://example.org/",
      viewport: { width: 1280, height: 800, pixelRatio: 1 },
      title: "Parcels of Ann",
      scroll: { x: 0, y: 300 },
      pageState: { description: "Step 2 of 3", now: '{"step":2}' },
      browser: {
        name: "Browser 1",
        platform: "Linux",
        language: "en",
        colorScheme: "dark",
        reducedMotion: true,
        graphics: "Card 2",
      },
    },
  } as const;
  const changes = [{ value: "gap", label: "Gap", from: 4, to: 8 }];
  const marked = comment(1, "Wider", { target: [{ ...target(31), state }] });
  await person.keep(withValueChanges(withKind(marked, "fix"), changes));
  await sendAll(person, shown);
  await deliver();
  const { message = "" } = service.entries[0] ?? {};
  assert.equal(
    message,
    [
      'Wider\nChange "Gap" from 4 to 8\n\nComment 000000000001\nKind: fix\nAbout: #target-31',
      "Scrolled: 0, 300",
      "State: Step 2 of 3",
      "Browser: Browser 1, Linux, en, dark, reduced motion, Card 2",
      "The data of its state go along as pageState.",
    ].join("\n"),
  );
});

test("the service gets a response as the data that it is, and a question with its step, both with the id that the request has in its file", async () => {
  const { person, request: showRequest, shown, deliver } = await openWindow(memoryStorage());
  const { id: request } = await showRequest(page, cards);
  const answers = [{ question: "layout", answer: "cards" }];
  await person.keep(response(1, 0, answers, { target: [request] }));
  await sendAll(person, shown);
  await person.keep(reply(2, 0, { target: [request], "sf:step": "layout" }));
  await sendAll(person, shown);
  await deliver();
  await person.withdraw(id(1));
  await deliver();
  assert.deepEqual(
    service.entries.map(({ message }) => message),
    [
      `${JSON.stringify({ request: cards.id, isFinished: false, answers })}\n\nResponse 000000000001 to request ${cards.id}`,
      `Which one?\n\nQuestion 000000000002 about step "layout" of request ${cards.id}`,
      `${JSON.stringify({ request: cards.id, withdrawn: true })}\n\nResponse 000000000001 to request ${cards.id}\nThe person has withdrawn this.`,
    ],
  );
});

test("of what is sent together each comes by itself, and a page that closes halfway loses none and sends again only what had no answer", async () => {
  const storage = memoryStorage();
  const came: Parameters<Delivery["send"]>[0][] = [];
  const secondAnswer = Promise.withResolvers<Arrival>();
  const takes = (send: () => Promise<Arrival>): Delivery => ({
    outlivesPage: () => false,
    send(one) {
      came.push(one);
      return send();
    },
  });
  const first = await openWindow(
    storage,
    "halfway",
    takes(() =>
      came.length === 1 ? Promise.resolve({ status: "accepted" }) : secondAnswer.promise,
    ),
  );
  const { id: request } = await first.request(page, cards);
  const answers = [{ question: "layout", answer: "cards" }];
  await first.person.keep(comment(1, "Wider"));
  await first.person.keep(comment(2, "Greener"));
  await first.person.keep(response(3, 0, answers, { target: [request] }));
  await first.person.keep(reply(4, 0, { target: [request], "sf:step": "layout" }));
  await sendAll(first.person, first.shown);
  void first.deliver();
  assert.equal(await valueAtLast(async () => came.length, 2), 2);
  first.end();
  secondAnswer.reject(new Error("The page is gone."));

  const next = await openWindow(
    storage,
    "halfway",
    takes(async () => ({ status: "accepted" })),
  );
  mock.timers.tick(patienceMilliseconds);
  await next.deliver();
  await next.deliver();
  assert.deepEqual(
    came.map(({ item, request: asked }) => [item.id, asked]),
    [
      [id(1), undefined],
      [id(2), undefined],
      [id(2), undefined],
      [id(3), cards.id],
      [id(4), cards.id],
    ],
  );
  assert.equal(came[1]?.id, came[2]?.id, "so that the receiver knows it again");
  assert.equal(new Set(came.map((one) => one.id)).size, 4);
  assert.deepEqual(next.now(), { isSending: false, refused: [], incomplete: [] });
});

test("a session that puts several things into one batch gets none of them sent, instead of only the first", async () => {
  const { person, agent } = await openWithOneTab(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await person.keep(comment(2, "Greener"));
  await person.send([id(1), id(2)]);
  let count = 0;
  const { deliver } = openDeliveries({
    agent,
    delivery: {
      async send() {
        count += 1;
        return { status: "accepted" };
      },
      outlivesPage: () => true,
    },
    onTheWay: onTheWayIn("several", patienceMilliseconds),
    alone: (act) => act(),
    changed: () => undefined,
  });
  await deliver();
  assert.deepEqual([count, agent.waiting()[0]?.items.length], [0, 2]);
});

test("the service gets the new words that a person suggests, also when they say nothing else", async () => {
  const { person, shown, deliver } = await openWindow(memoryStorage());
  const quote = { type: "TextQuoteSelector", exact: "Three parcels" } as const;
  const about: Comment["target"][0] = { ...target(31), selector: [quote] };
  const withNewWords = (number: number, to: string): Comment =>
    withSuggestedEdit(comment(number, "", { target: [about] }), { target: id(31), to });
  await person.keep(withNewWords(1, "Four parcels"));
  await person.keep(withNewWords(2, ""));
  await sendAll(person, shown);
  await deliver();
  assert.deepEqual(firstLines(), [
    'Suggested edit: "Three parcels" to "Four parcels"',
    'Suggested edit: remove "Three parcels"',
  ]);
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
          await first.person.keep((index % 2 === 0 ? marked : comment)(index + 1, said));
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
          const words = [...asked].filter((name) => !name.endsWith("-pictures"));
          assert.equal(words.length, count, "no words wait for the next visit");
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
        assert.equal(firstLines().length, count, "none arrives twice");
        const pictures = new Set(picturesThatCame());
        if (!given.includes("refused")) {
          assert.equal(pictures.size, Math.ceil(count / 2), "each picture arrives");
        }
        assert.deepEqual(new Set(firstLines()), new Set(words), "all arrive");
        assert.equal(meetings, 0, "none is sent while it is still on its way");
        assert.partialDeepStrictEqual(second.now(), { isSending: false, refused: [] });
        storage[Symbol.dispose]();
        storageOfNext[Symbol.dispose]();
      },
    ),
    { seed: 7, numRuns: 300 },
  );
});

test("what is on its way together with a page that is left stays below the limit of browsers", async () => {
  const { person, shown, deliver, end } = await openWindow(memoryStorage());
  for (const [index, letters] of [3900, 3900, 3900, 3900, 3900, 3000, 100].entries()) {
    await person.keep(comment(index + 1, `${index + 1}${"€".repeat(letters)}`));
  }
  await sendAll(person, shown);
  service.faults.push("page");
  await deliver();
  const { fetch: usual } = globalThis;
  let [bytesNow, mostBytes] = [0, 0];
  globalThis.fetch = async (url, init) => {
    const bytes = init?.keepalive ? Buffer.byteLength(String(init.body)) : 0;
    bytesNow += bytes;
    mostBytes = Math.max(mostBytes, bytesNow);
    try {
      return await usual(url, init);
    } finally {
      bytesNow -= bytes;
    }
  };
  end();
  await stepsOf(5);
  assert.ok(mostBytes <= mostBytesOfBrowsers, `${mostBytes} bytes`);
  assert.deepEqual(
    firstLines().map(([number]) => number),
    ["1", "2", "3", "4", "5", "7"],
  );
});

test("what the service refused is not sent again each time the page is hidden", async () => {
  const { person, shown, deliver, sendBeforeLeaving } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await sendAll(person, shown);
  service.faults.push("refused");
  await deliver();
  sendBeforeLeaving();
  await stepsOf(5);
  assert.equal(requests, 1);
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
  assert.deepEqual([requests, next.now()], [1, { isSending: true, refused: [], incomplete: [] }]);
  mock.timers.tick(patienceMilliseconds);
  assert.deepEqual(await valueAtLast(async () => firstLines(), ["Wider"]), ["Wider"]);
});

test("a page that comes back into view knows all answers that came meanwhile", async () => {
  const { person, shown, deliver, sendBeforeLeaving, now } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await person.keep(comment(2, "Greener"));
  await sendAll(person, shown);
  service.faults.push("page", "rate-limited");
  sendBeforeLeaving();
  await deliver();
  assert.equal(now()?.trouble?.status, "rate-limited");
  mock.timers.tick(60_000);
  const all = ["Wider", "Greener"];
  assert.deepEqual(await valueAtLast(async () => firstLines(), all), all);
});

test("a page that is left sends nothing to a service that has just asked to wait", async () => {
  const { person, shown, deliver, end } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await sendAll(person, shown);
  service.faults.push("rate-limited");
  await deliver();
  end();
  await stepsOf(5);
  assert.equal(requests, 1);
});

test("of what other pages have on the way, the one that is free first goes out first", async () => {
  const freeAt = new Map([
    [id(1), Date.now() + 60_000],
    [id(2), Date.now() + 30_000],
  ]);
  const taken: string[] = [];
  const { deliver } = openDeliveries({
    agent: {
      read: async () => undefined as never,
      waiting: () =>
        [...freeAt.keys()]
          .filter((batch) => !taken.includes(batch))
          .map((batch) => ({
            id: batch,
            items: [comment(1, "Wider")],
            requests: new Map(),
            agents: new Set(),
          })),
      acknowledge: async () => undefined,
    },
    delivery: {
      send: async ({ id: batch }) => {
        taken.push(batch);
        return { status: "accepted" };
      },
      outlivesPage: () => true,
    },
    onTheWay: {
      until: (batch) => [freeAt.get(batch) ?? 0].find((time) => time > Date.now()),
      begin: () => undefined,
      end: () => undefined,
    },
    alone: (act) => act(),
    changed: () => undefined,
  });
  await deliver();
  mock.timers.tick(30_000);
  assert.deepEqual(await valueAtLast(async () => taken, [id(2)]), [id(2)]);
});

test("a service that asks a leaving page to wait gets nothing more, also before the next pass", async () => {
  const { person, shown, deliver, sendBeforeLeaving } = await openWindow(memoryStorage(), "held");
  await person.keep(comment(1, "Wider"));
  await sendAll(person, shown);
  const lock = Promise.withResolvers<void>();
  const otherWindow = navigator.locks.request("held", () => lock.promise);
  service.faults.push("rate-limited");
  sendBeforeLeaving();
  await stepsOf(10);
  sendBeforeLeaving();
  await stepsOf(10);
  assert.equal(requests, 1);
  lock.resolve();
  await otherWindow;
  await deliver();
});

test("what a page sends as it is hidden is told as arrived when it is in view again", async () => {
  const { person, shown, sendBeforeLeaving, now } = await openWindow(memoryStorage());
  await person.keep(comment(1, "Wider"));
  await sendAll(person, shown);
  sendBeforeLeaving();
  const arrived = { isSending: false, refused: [], incomplete: [] };
  assert.deepEqual(await valueAtLast(async () => now(), arrived), arrived);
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
  async #write({ person, hearNews }: Window, number: number): Promise<void> {
    await hearNews();
    const words = `${number}, after "${this.#lastWords.get(number) ?? ""}"`;
    await person.keep((number % 2 === 0 ? marked : comment)(number, words));
    this.#lastWords.set(number, words);
  }
  async take({ window: index, act, fault, isWaitedFor }: Step): Promise<void> {
    if (act === "leave") {
      this.#leave(index);
      return;
    }
    if (act === "wait") {
      await answersCome();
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
    mock.timers.tick(patienceMilliseconds);
    await deliver();
    close();
    assert.deepEqual(now(), { isSending: false, refused: [], incomplete: [] });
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

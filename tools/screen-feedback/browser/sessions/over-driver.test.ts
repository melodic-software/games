import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { newReply } from "../../core/annotation.ts";
import { openWithOneTab } from "../../core/fixtures/window.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import type { FromDocument, ToDocument } from "../../core/wire.ts";
import type { Connection } from "../slice.ts";
import { sessionOverDriver } from "./over-driver.ts";

test("what an older version asked for does not count for the newer one in the same document", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const names = { ask: "askInTest", hear: "hearInTest", world: "" };
  const asked: FromDocument[] = [];
  Object.assign(globalThis, { [names.ask]: (text: string) => asked.push(JSON.parse(text)) });
  const tell = (told: ToDocument): unknown =>
    Reflect.get(globalThis, names.hear)(JSON.stringify(told));
  const isDone = (index: number): void => {
    const { request } = asked[index] as FromDocument;
    tell({ type: "outcome", request, outcome: { isDone: true } });
  };
  const versionOf = (version: number) =>
    sessionOverDriver(names, {
      version,
      isLate: false,
      connected: () => undefined,
      framed: () => undefined,
    });

  void versionOf(1).keep({ item: newReply("older") });
  let isKept = false;
  const kept = versionOf(2)
    .keep({ item: newReply("newer") })
    .then(() => {
      isKept = true;
    });
  isDone(0);
  await setImmediate();
  assert.equal(isKept, false);
  isDone(1);
  await kept;
});

function showPage(visibilityState: DocumentVisibilityState): EventTarget {
  const document = Object.assign(new EventTarget(), { visibilityState });
  Object.assign(globalThis, {
    window: globalThis,
    top: globalThis,
    document,
    addEventListener: () => undefined,
  });
  return document;
}

test("a program that is gone is noticed in time, and a hidden page asks nothing", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const document = showPage("visible");
  const names = { ask: "askInTest", hear: "hearInTest", world: "" };
  const asked: FromDocument[] = [];
  Object.assign(globalThis, { [names.ask]: (text: string) => asked.push(JSON.parse(text)) });
  const connections: Connection[] = [];
  const session = sessionOverDriver(names, {
    version: 1,
    isLate: false,
    connected: (now) => connections.push(now),
    framed: () => undefined,
  });
  const over = new AbortController();
  session.open(() => undefined, over.signal);
  const answerLast = (): void => {
    const { request } = asked.at(-1) as FromDocument;
    const told: ToDocument = { type: "outcome", request, outcome: { isDone: true } };
    Reflect.get(globalThis, names.hear)(JSON.stringify(told));
  };
  answerLast();
  t.mock.timers.tick(2000);
  answerLast();
  assert.deepEqual(
    [asked.map(({ type }) => type), connections],
    [
      ["open", "check"],
      ["connected", "connected"],
    ],
  );

  Object.assign(document, { visibilityState: "hidden" });
  document.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(600_000);
  assert.equal(asked.length, 2);

  Object.assign(document, { visibilityState: "visible" });
  document.dispatchEvent(new Event("visibilitychange"));
  answerLast();
  t.mock.timers.tick(1500);
  t.mock.timers.tick(3000);
  assert.deepEqual([asked.length, connections.at(-1)], [4, "disconnected"]);
  over.abort();
});

test("a tool counts from the click on, and no older answer brings another back", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  showPage("visible");
  const names = { ask: "askInTest", hear: "hearInTest", world: "" };
  const asked: FromDocument[] = [];
  Object.assign(globalThis, { [names.ask]: (text: string) => asked.push(JSON.parse(text)) });
  const tell = (told: ToDocument): unknown =>
    Reflect.get(globalThis, names.hear)(JSON.stringify(told));
  const session = sessionOverDriver(names, {
    version: 1,
    isLate: false,
    connected: () => undefined,
    framed: () => undefined,
  });
  const tools: (string | undefined)[] = [];
  const { signal } = new AbortController();
  session.open((push) => {
    if (push.type === "tool") {
      tools.push(push.tool);
    } else if (push.type === "session-state") {
      tools.push(push.sessionState.tool);
    }
  }, signal);
  session.useTool("point");
  session.useTool("pen");
  assert.deepEqual(tools, ["point", "pen"]);
  const { person } = await openWithOneTab(memoryStorage());
  person.open((push) => tell({ type: "push", push }), signal);
  assert.equal(tools.pop(), "pen", "the first state was told before the driver heard of the pen");
  const [, ...requests] = asked;
  for (const [at, { request }] of requests.entries()) {
    tell({ type: "push", push: { type: "tool", tool: ["point", "pen"][at] ?? "" } });
    tell({ type: "outcome", request, outcome: { isDone: true } });
    await setImmediate();
  }
  assert.deepEqual(tools, ["point", "pen"]);
  tell({ type: "push", push: { type: "tool", tool: "arrow" } });
  assert.equal(tools.at(-1), "arrow", "another frame of the page has a say too");
});

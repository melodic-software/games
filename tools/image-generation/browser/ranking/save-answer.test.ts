import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { ChangedSet, Saving } from "./messages.ts";
import { openSaving } from "./save-answer.ts";

const change = (set: number, at: number): ChangedSet => ({
  set,
  at,
  answer: { presses: [], ending: "skip" },
});

function openPage(t: TestContext) {
  const page = new EventTarget();
  Object.assign(globalThis, { addEventListener: page.addEventListener.bind(page) });
  t.after(() => Reflect.deleteProperty(globalThis, "addEventListener"));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  return page;
}

test("disposing stops retries and removes the pagehide listener", async (t) => {
  const page = openPage(t);
  const request = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline");
  });
  const saving = openSaving("visit", () => undefined);
  saving.save(change(0, 1));
  await setImmediate();
  t.mock.timers.runAll();
  await setImmediate();
  assert.equal(request.mock.callCount(), 2);
  assert.equal(getEventListeners(page, "pagehide").length, 1);

  saving.dispose();
  await saving.settled();
  assert.equal(getEventListeners(page, "pagehide").length, 0);
  t.mock.timers.runAll();
  await setImmediate();
  assert.equal(request.mock.callCount(), 2);
});

test("offline changes wait one second and retry only the newest answer per set", async (t) => {
  openPage(t);
  const sent: Saving[] = [];
  const problems: string[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    sent.push(JSON.parse(String(options.body)));
    if (sent.length === 1) {
      throw new Error("offline");
    }
    return new Response();
  });
  const saving = openSaving("visit", (problem) => problems.push(problem));
  saving.save(change(0, 1));
  await setImmediate();
  assert.ok(problems[0]);
  saving.save(change(1, 2));
  saving.save(change(0, 3));
  t.mock.timers.tick(999);
  await setImmediate();
  assert.equal(sent.length, 1);
  t.mock.timers.tick(1);
  await saving.settled();
  assert.deepEqual(sent[1], { visit: "visit", turn: 2, changed: [change(0, 3), change(1, 2)] });
  assert.equal(problems.at(-1), "");
  saving.dispose();
});

test("a refusal stops retries but pagehide still sends all pending changes with keepalive", async (t) => {
  const page = openPage(t);
  const problems: string[] = [];
  const sent: RequestInit[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, options: RequestInit) => {
    sent.push(options);
    return new Response("refused", { status: 409 });
  });
  const saving = openSaving("visit", (problem) => problems.push(problem));
  saving.save(change(0, 1));
  saving.save(change(1, 2));
  saving.save(change(1, 3));
  await saving.settled();
  assert.match(problems.join(" "), /refused/);
  t.mock.timers.runAll();
  assert.equal(sent.length, 1);
  page.dispatchEvent(new Event("pagehide"));
  assert.deepEqual(
    sent.map((one) => one.keepalive),
    [false, true],
  );
  assert.deepEqual(JSON.parse(String(sent[1]?.body)), {
    visit: "visit",
    turn: 2,
    changed: [change(0, 1), change(1, 3)],
  });
  saving.dispose();
});

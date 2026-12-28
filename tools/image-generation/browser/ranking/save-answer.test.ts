import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import { openSaving } from "./save-answer.ts";

test("disposing stops retries and removes the pagehide listener", async (t) => {
  const page = new EventTarget();
  Object.assign(globalThis, { addEventListener: page.addEventListener.bind(page) });
  t.after(() => Reflect.deleteProperty(globalThis, "addEventListener"));
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const request = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("offline");
  });
  const saving = openSaving("visit", () => undefined);
  saving.save({ set: 0, at: 1, answer: { presses: [], ending: "skip" } });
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

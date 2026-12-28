import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";

import { saveQueue } from "./save-queue.ts";

test("saves run one at a time and settle only after the newest change", async () => {
  const first = Promise.withResolvers<void>();
  const sent: string[] = [];
  const queue = saveQueue<string>({
    retryMilliseconds: 1,
    retrying: assert.fail,
    async send([change]) {
      sent.push(change);
      await first.promise;
      return "saved";
    },
  });
  queue.give("first");
  const done = queue.settled();
  queue.give("second");
  queue.give("third");
  assert.deepEqual(sent, ["first"]);
  first.resolve();
  await done;
  assert.deepEqual(sent, ["first", "third"]);
  assert.equal(queue.pending, false);
  queue.flush(() => assert.fail("a saved change was sent again"));
});

test("a new edit replaces a delayed retry and disposal drops the next retry", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const sent: string[] = [];
  const queue = saveQueue<string>({
    retryMilliseconds: 100,
    retrying: () => undefined,
    async send([change]) {
      sent.push(change);
      throw new Error("offline");
    },
  });
  queue.give("first", 0);
  assert.deepEqual(sent, []);
  t.mock.timers.tick(0);
  await setImmediate();
  queue.give("latest", 1);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.ok(queue.pending);
  queue.dispose();
  await queue.settled();
  t.mock.timers.runAll();
  assert.deepEqual(sent, ["first", "latest"]);
});

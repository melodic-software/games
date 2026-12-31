import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { newReply } from "../../core/annotation.ts";
import type { FromDocument, ToDocument } from "../../core/wire.ts";
import { sessionOverDriver } from "./over-driver.ts";

test("what an older version asked for does not count for the newer one in the same document", async () => {
  const names = { ask: "askInTest", hear: "hearInTest", world: "" };
  const asked: FromDocument[] = [];
  Object.assign(globalThis, {
    [names.ask]: (text: string) => asked.push(JSON.parse(text)),
  });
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

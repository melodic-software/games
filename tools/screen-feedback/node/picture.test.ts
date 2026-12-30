import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { openCamera } from "./picture.ts";
import type { Protocol } from "./protocol.ts";

test("a mark that follows another at once has its picture too, and neither shows the tool", async () => {
  let isHidden = false;
  const camera = openCamera(async (call) => {
    await setImmediate();
    const wasHidden = isHidden;
    isHidden = call.startsWith("hide");
    return isHidden || wasHidden;
  });
  const protocol = {
    async send() {
      await setImmediate();
      return { data: isHidden ? "the page" : "the tool" };
    },
  } as Partial<Protocol> as Protocol;
  assert.deepEqual(await Promise.all([camera.take(protocol, true), camera.take(protocol, false)]), [
    "the page",
    "the page",
  ]);
});

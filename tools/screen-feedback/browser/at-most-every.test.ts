import assert from "node:assert/strict";
import { test } from "node:test";

import { atMostEvery } from "./at-most-every.ts";

test("what is told in every frame is shown at once, now and then, and as it was at last", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const shown: number[] = [];
  const tell = atMostEvery(200, () => void shown.push(now));
  for (now = 1; now <= 30; now += 1) {
    tell();
    context.mock.timers.tick(16);
  }
  assert.deepEqual(shown, [1, 13, 25]);
  now = 31;
  context.mock.timers.tick(1000);
  assert.deepEqual(shown, [1, 13, 25, 31]);
});

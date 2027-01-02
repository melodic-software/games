import assert from "node:assert/strict";
import { test } from "node:test";

import { atMostEvery } from "./at-most-every.ts";

test("what is told in every frame is shown at once, now and then, and as it was at last", (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let now = 0;
  const shown: number[] = [];
  const show = atMostEvery(200, () => void shown.push(now));
  const tellAt = (frame: number): void => {
    now = frame;
    show();
    context.mock.timers.tick(20);
  };
  for (let frame = 1; frame <= 25; frame += 1) {
    tellAt(frame);
  }
  assert.deepEqual(shown, [1, 10, 20]);
  context.mock.timers.tick(1000);
  assert.deepEqual(shown, [1, 10, 20, 25]);
});

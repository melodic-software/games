import assert from "node:assert/strict";
import test from "node:test";

import { Drawing } from "./repaint-scheduler.ts";

test("A hidden panel kept drawing over a running game.", () => {
  const asked: (() => void)[] = [];
  let paintings = 0;
  const drawing = new Drawing(
    () => {
      paintings += 1;
    },
    (paint) => asked.push(paint),
  );
  const frame = (): void => {
    for (const paint of asked.splice(0)) {
      paint();
    }
  };
  drawing.wish();
  drawing.wish();
  frame();
  assert.equal(paintings, 1, "two wishes, one painting");
  drawing.wish();
  drawing.isSeen = false;
  frame();
  drawing.wish();
  assert.equal(asked.length, 0, "no frame is even asked for");
  assert.equal(paintings, 1);
  drawing.isSeen = true;
  frame();
  assert.equal(paintings, 2, "it catches up once");
});

import assert from "node:assert/strict";
import { test } from "node:test";

import { checkedDrawing } from "./check-handed-over.ts";

const ball = { name: "Ball", box: { x: 1, y: 2, width: 3, height: 4 } };

test("what a page stores with an object is kept as text, and only what is known is taken", () => {
  assert.deepEqual(checkedDrawing(ball), ball);
  const more = { ...ball, anchor: { at: [1, 2] }, isHidden: false, color: "red" };
  assert.deepEqual(checkedDrawing(more), { ...ball, anchor: '{"at":[1,2]}' });
  assert.deepEqual(checkedDrawing({ ...ball, isHidden: true }), { ...ball, isHidden: true });
  assert.equal(checkedDrawing(undefined), undefined);
});

test("an anchor that is too long as text is refused", () => {
  assert.throws(
    () => checkedDrawing({ ...ball, anchor: "a".repeat(5000) }),
    /more than 4000 letters/,
  );
});

import assert from "node:assert/strict";
import test from "node:test";

import { actionFor, type Holder, isPressHeard, type KeyAction } from "./key-actions.ts";

const press = (key: string, held: { ctrlKey?: boolean; shiftKey?: boolean } = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false,
  ...held,
});
const action = (keys: string[], isReady = true): KeyAction => ({
  keys,
  shown: keys.join(),
  does: "",
  group: "",
  isReady: () => isReady,
  press: () => undefined,
});
const [open, back, save, next, asleep, send] = [
  action(["v"]),
  action(["Control+z"]),
  action(["Control+s"]),
  action(["Enter"]),
  action(["x"], false),
  action(["Control+Enter"]),
];
const actions = [open, back, save, next, asleep, send];
const taken = (one: ReturnType<typeof press>, holder: Holder = "nothing") =>
  actionFor(one, holder, actions);

test("A key pressed in a panel also moved the player.", () => {
  assert.equal(taken(press("v")), open);
  assert.equal(taken(press("V")), open);
  assert.equal(taken(press("z", { ctrlKey: true })), back);
  for (const key of ["ArrowLeft", " ", "w", "z", "x"]) {
    assert.equal(taken(press(key)), undefined, key);
  }
});

test("a control keeps the keys it needs itself", () => {
  assert.equal(taken(press("v"), "writing"), undefined);
  assert.equal(taken(press("z", { ctrlKey: true }), "writing"), undefined);
  assert.equal(taken(press("s", { ctrlKey: true }), "writing"), save);
  assert.equal(taken(press("Enter", { ctrlKey: true }), "writing"), send);
  assert.equal(taken(press("Enter"), "writing"), undefined);
  assert.equal(taken(press("Enter"), "button"), undefined);
  assert.equal(taken(press("Enter"), "slider"), undefined);
  assert.equal(taken(press("v"), "slider"), open);
});

test("a key that is held down switches something once, and only steps go on", () => {
  const onOff = action([" "]);
  assert.deepEqual(
    [false, true, true].map((again) => isPressHeard(onOff, again)),
    [true, false, false],
  );
  const step = { ...onOff, repeats: true };
  assert.deepEqual(
    [false, true, true].map((again) => isPressHeard(step, again)),
    [true, true, true],
  );
});

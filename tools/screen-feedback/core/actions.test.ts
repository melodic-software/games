import assert from "node:assert/strict";
import test from "node:test";

import { actionRecorder, type Seen } from "./actions.ts";
import { at, target } from "./fixtures/conversation.ts";
import type { Action } from "./generated/feedback-log.ts";

const did = (action: Action): Seen => ({ type: "action", action });
const pressed = (key: string): Action => ({ at: at(1), action: "key", key });
const down = (key: string): Seen => ({ type: "modifier-down", key, at: at(1) });
const up: Seen = { type: "modifier-up" };
const click: Action = { at: at(1), action: "click", on: target(31) };

function recorded(...seen: Seen[]): readonly Action[] {
  const actions: Action[] = [];
  seen.forEach(actionRecorder((more) => actions.push(...more)));
  return actions;
}

test("the way to a shortcut of the tool is not an action", () => {
  const shortcut = [down("Alt"), down("Alt+Shift"), { type: "private" } as const, up, up];
  assert.deepEqual(recorded(did(click), ...shortcut), [click]);
});

test("a modifier that is meant for the page is an action", () => {
  assert.deepEqual(recorded(down("Shift"), down("Shift"), up), [pressed("Shift")], "held");
  assert.deepEqual(recorded(down("Shift"), up, down("Shift"), up), [
    pressed("Shift"),
    pressed("Shift"),
  ]);
  assert.deepEqual(recorded(down("Shift"), did(click)), [pressed("Shift"), click]);
  assert.deepEqual(recorded(down("Control"), did(pressed("Control+S")), up), [
    pressed("Control+S"),
  ]);
});

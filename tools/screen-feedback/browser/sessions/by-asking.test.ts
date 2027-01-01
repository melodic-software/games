import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { Found } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import { comment } from "../../core/fixtures/conversation.ts";
import { resolve } from "../../core/settings.ts";
import { textOf } from "../../core/text.ts";
import { sessionByAsking } from "./by-asking.ts";

test("a page knows what is written in it before the program answers", async () => {
  const answered = Promise.withResolvers<Found>();
  const { calls, listen, tell } = sessionByAsking(() => answered.promise);
  const heard: string[] = [];
  const hear = (push: Push): void => {
    if (push.type === "editor") {
      heard.push(push.writing ? textOf(push.writing.item) : "");
    }
  };
  listen(hear, new AbortController().signal);
  calls.setWriting({ item: comment(1, "Wid") });
  calls.setWriting({ item: comment(1, "Wider") });
  await setImmediate();
  assert.equal(heard.at(-1), "Wider");
  tell({ type: "editor", writing: { item: comment(1, "Wid") } });
  assert.equal(heard.at(-1), "Wider", "an older answer changes nothing");
  answered.resolve({});
  await setImmediate();
  tell({ type: "editor" });
  assert.equal(heard.at(-1), "");
});

type Calls = ReturnType<typeof sessionByAsking>["calls"];
const older = {
  "a fold": (calls: Calls) => calls.set("windows.panel", { isFolded: true }),
  "a change of the themes": (calls: Calls) => calls.changeThemes({ act: "drop", name: "Mine" }),
};
for (const [what, askOlder] of Object.entries(older)) {
  test(`the answer to ${what} never shows itself over a newer change`, async () => {
    const answers = [Promise.withResolvers<void>(), Promise.withResolvers<void>()] as const;
    const waiting = [...answers];
    const { calls, listen, tell } = sessionByAsking(async () => {
      await waiting.shift()?.promise;
      return {};
    });
    const heard: (boolean | undefined)[] = [];
    listen((push) => {
      if (push.type === "settings") {
        heard.push(push.settings.windows["panel"]?.isFolded);
      }
    }, new AbortController().signal);
    const tellFolded = (isFolded: boolean): void => {
      const given = { user: { windows: { panel: { isFolded } } } };
      tell({ type: "settings", settings: resolve({ given, themes: [] }) });
    };

    void askOlder(calls);
    void calls.set("windows.panel", { isFolded: false });
    tellFolded(true);
    answers[0].resolve();
    await setImmediate();
    assert.deepEqual(heard, [], "the older state is not shown while the newer one is on its way");
    tellFolded(false);
    answers[1].resolve();
    await setImmediate();
    assert.deepEqual(heard, [false]);
    tellFolded(true);
    assert.deepEqual(heard, [false, true], "what another window changes is shown at once");
  });
}
test("the older answer is held back also while the themes change", async () => {
  const answer = Promise.withResolvers<void>();
  const { calls, listen, tell } = sessionByAsking(async () => {
    await answer.promise;
    return { theme: "Mine 2" };
  });
  let heard = 0;
  listen(() => {
    heard += 1;
  }, new AbortController().signal);
  const changed = calls.changeThemes({ act: "save", name: "Mine" });
  tell({ type: "settings", settings: resolve({ given: {}, themes: [] }) });
  assert.equal(heard, 0);
  answer.resolve();
  assert.equal(await changed, "Mine 2");
  assert.equal(heard, 1, "once the change is answered, its settings are shown");
});

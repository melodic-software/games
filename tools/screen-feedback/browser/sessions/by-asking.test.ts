import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { Found } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import { comment } from "../../core/fixtures/conversation.ts";
import { Refused } from "../../core/refused.ts";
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

test("a window that was collapsed and expanded at once collapsed itself again for a moment", async () => {
  const answers = [Promise.withResolvers<void>(), Promise.withResolvers<void>()] as const;
  const waiting = [...answers];
  const { calls, listen, tell } = sessionByAsking(async () => {
    await waiting.shift()?.promise;
    return {};
  });
  const heard: (boolean | undefined)[] = [];
  listen((push) => {
    if (push.type === "settings") {
      heard.push(push.settings.windows["panel"]?.isCollapsed);
    }
  }, new AbortController().signal);
  const tellCollapsed = (isCollapsed: boolean): void => {
    const given = { user: { windows: { panel: { isCollapsed } } } };
    tell({ type: "settings", settings: resolve({ given, themes: [] }) });
  };

  void calls.set("windows.panel", { isCollapsed: true });
  void calls.set("windows.panel", { isCollapsed: false });
  tellCollapsed(true);
  answers[0].resolve();
  await setImmediate();
  assert.deepEqual(heard, [], "the older state is not shown while the newer one is on its way");
  tellCollapsed(false);
  answers[1].resolve();
  await setImmediate();
  assert.deepEqual(heard, [false]);
  tellCollapsed(true);
  assert.deepEqual(heard, [false, true], "what another window changes is shown at once");
});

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

test("what a person changes shows before the program answers", async () => {
  const { calls, listen, tell } = sessionByAsking(() => new Promise(() => undefined));
  const heard: unknown[] = [];
  listen((push) => {
    heard.push(
      push.type === "settings"
        ? [
            push.settings.now.marks,
            push.settings.now.singleKeyShortcuts,
            push.settings.windows["panel"],
          ]
        : push,
    );
  }, new AbortController().signal);
  const given = { user: { windows: { panel: { position: "left" } } } };
  tell({ type: "settings", settings: resolve({ given, themes: [] }) });
  void calls.set("marks", false);
  await setImmediate();
  void calls.set("windows.panel", { isCollapsed: true });
  await setImmediate();
  void calls.set("marks", true);
  await setImmediate();
  const panel = { position: "left", isCollapsed: true };
  assert.deepEqual(heard.splice(0), [
    [true, true, { position: "left" }],
    [false, true, { position: "left" }],
    [false, true, panel],
    [true, true, panel],
  ]);
  calls.hide(["1"]);
  calls.filter("resolved");
  calls.sort("lastUpdated");
  assert.deepEqual(heard, [
    { type: "hidden", hiddenComments: ["1"] },
    { type: "filter", filter: "resolved" },
    { type: "sorting", sorting: "lastUpdated" },
  ]);
});

test("the answer to an older choice does not take back a newer one", () => {
  const { calls, listen, tell } = sessionByAsking(() => new Promise(() => undefined));
  const heard: unknown[] = [];
  listen((push) => heard.push(push), new AbortController().signal);
  calls.filter("unread");
  calls.filter("open");
  tell({ type: "filter", filter: "unread" });
  assert.deepEqual(heard.at(-1), { type: "filter", filter: "open" });
});

test("a change that is refused does not stay on the screen", async () => {
  const { calls, listen, tell } = sessionByAsking(() => Promise.reject(new Error("Full")));
  const heard: boolean[] = [];
  listen((push) => {
    if (push.type === "settings") {
      heard.push(push.settings.now.marks);
    }
  }, new AbortController().signal);
  tell({ type: "settings", settings: resolve({ given: {}, themes: [] }) });
  await assert.rejects(calls.set("marks", false), /Full/);
  await setImmediate();
  assert.deepEqual([heard[0], heard.at(-1)], [true, true]);
});

test("a window collapsed on this page only stays so, until a change of it is stored", async () => {
  const answers = [new Refused("not-set", "Broken."), new Refused("not-set", "Broken."), undefined];
  const { calls, listen, tell } = sessionByAsking(async () => {
    const error = answers.shift();
    if (error) {
      throw error;
    }
    return {};
  });
  const heard: unknown[] = [];
  listen((push) => {
    if (push.type === "settings") {
      const { windows, now } = push.settings;
      heard.push([windows["panel"]?.isCollapsed, now.marks]);
    }
  }, new AbortController().signal);
  const tellCollapsed = (isCollapsed: boolean): void => {
    const given = { user: { windows: { panel: { isCollapsed } } } };
    tell({ type: "settings", settings: resolve({ given, themes: [] }) });
  };
  tellCollapsed(false);
  await assert.rejects(calls.set("windows.panel", { isCollapsed: true }), /Broken/);
  await assert.rejects(calls.set("marks", false), /Broken/);
  await setImmediate();
  tellCollapsed(false);
  assert.deepEqual(heard.at(-1), [true, true], "only the window stays as the person left it");

  const stored = calls.set("windows.panel", { isCollapsed: false });
  tellCollapsed(false);
  await stored;
  assert.deepEqual(heard.at(-1), [false, true]);
  tellCollapsed(true);
  assert.deepEqual(heard.at(-1), [true, true]);
  tellCollapsed(false);
  assert.deepEqual(heard.at(-1), [false, true], "nothing is held any longer");
});

test("choices that nobody answered are asked again in the next session", async () => {
  const gone = sessionByAsking(() => new Promise(() => undefined));
  gone.calls.filter("resolved");
  gone.calls.hide(["1"]);
  gone.calls.useTool("Point");
  void gone.calls.set("marks", false);
  const choices = gone.calls.unanswered();
  assert.deepEqual(choices, [
    { type: "filter", filter: "resolved" },
    { type: "hide", comments: ["1"] },
    { type: "set", name: "marks", value: false },
  ]);

  const asked: unknown[] = [];
  const next = sessionByAsking(async (one) => {
    asked.push(one);
    return {};
  });
  next.calls.askAgain(choices);
  assert.deepEqual(asked, choices);
  await setImmediate();
  assert.deepEqual(next.calls.unanswered(), []);
});

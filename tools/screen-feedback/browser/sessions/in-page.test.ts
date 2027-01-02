import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { hasBody } from "../../core/annotation.ts";
import type { PersonSession } from "../../core/contracts.ts";
import { contentOf } from "../../core/edit.ts";
import { comment } from "../../core/fixtures/conversation.ts";
import { openWithOneTab } from "../../core/fixtures/window.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import { textOf } from "../../core/text.ts";
import { sessionInPage } from "./in-page.ts";

test("a tool counts from the click on, and no older answer brings another back", async () => {
  const opened = Promise.withResolvers<PersonSession>();
  const session = sessionInPage(opened.promise);
  const tools: (string | undefined)[] = [];
  session.open((push) => {
    if (push.type === "tool") {
      tools.push(push.tool);
    } else if (push.type === "session-state") {
      tools.push(push.sessionState.tool);
    }
  }, new AbortController().signal);
  session.useTool("point");
  session.useTool("pen");
  assert.deepEqual(tools, ["point", "pen"]);
  const { openTab } = await openWithOneTab(memoryStorage());
  const tab = openTab();
  tab.useTool("arrow");
  opened.resolve(tab);
  await setImmediate();
  assert.deepEqual(tools, ["point", "pen", "pen"], "the first state is older than the pen");
  tab.useTool("arrow");
  assert.equal(tools.at(-1), "arrow");
});

test("words that were stored before the page heard of it are not a second comment", async () => {
  const { openTab, agent } = await openWithOneTab(memoryStorage());
  const session = sessionInPage(Promise.resolve(openTab()));
  const [first, next] = [comment(1, "Wi"), comment(1, "Wider")];
  await session.keep({ item: first });
  await session.keep({ item: next, unanswered: [contentOf(first)] });
  await session.keep({ item: comment(1, "Widest"), basedOn: contentOf(next) });
  await session.send([first.id]);
  const [batch] = agent.waiting();
  assert.deepEqual(batch?.items.filter(hasBody).map(textOf), ["Widest"]);
});

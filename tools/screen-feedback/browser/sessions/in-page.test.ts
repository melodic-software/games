import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { PersonSession } from "../../core/contracts.ts";
import { openWithOneTab } from "../../core/fixtures/window.ts";
import { memoryStorage } from "../../core/memory-storage.ts";
import { sessionInPage } from "./in-page.ts";

test("a tool counts from the click on, and no older answer brings another back", async () => {
  const opened = Promise.withResolvers<PersonSession>();
  const session = sessionInPage(opened.promise, undefined);
  const tools: (string | undefined)[] = [];
  session.open(
    (push) => void (push.type === "tool" && tools.push(push.tool)),
    new AbortController().signal,
  );
  session.useTool("point");
  session.useTool("pen");
  assert.deepEqual(tools, ["point", "pen"]);
  const { person } = await openWithOneTab(memoryStorage());
  opened.resolve(person);
  await setImmediate();
  assert.deepEqual(tools, ["point", "pen"]);
  person.useTool("arrow");
  assert.equal(tools.at(-1), "arrow");
});

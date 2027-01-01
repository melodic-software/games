import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import type { Found } from "../../core/asked.ts";
import type { Push } from "../../core/contracts.ts";
import { comment } from "../../core/fixtures/conversation.ts";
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

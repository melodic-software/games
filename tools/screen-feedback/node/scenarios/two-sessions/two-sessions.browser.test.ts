import assert from "node:assert/strict";
import { test } from "node:test";

import { middle } from "../../fixtures/stage.ts";
import { commentAt, inBrowser, openScenario } from "../scenarios.ts";

test("a remark reaches the session of its page and no other", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const one = await openScenario(cleanUp, "/page");
  const other = await openScenario(cleanUp, "/next");
  await commentAt(one, await middle(one.page, "#save"), "For the first");
  await commentAt(other, await middle(other.page, "#save"), "For the second");
  for (const [{ ask }, wanted] of [
    [one, "For the first"],
    [other, "For the second"],
  ] as const) {
    const { comments } = await ask({ word: "comments" });
    assert.deepEqual(
      comments.map(({ text }: { text: string }) => text),
      [wanted],
    );
  }
});

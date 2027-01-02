import assert from "node:assert/strict";
import { test } from "node:test";

import { seePicture } from "../../fixtures/picture.ts";
import { commentAt, inBrowser, openPageIn } from "../scenarios.ts";

const phone = { width: 390, height: 844 };

test("a comment on a moving message names the message and its prototype", inBrowser, async () => {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask, browser } = await openPageIn(cleanUp, import.meta.dirname, phone);
  const message = page.frameLocator("iframe >> nth=1").locator("#message-7");
  await message.waitFor();
  await person.press("Point");
  const box = await message.boundingBox();
  await person.press("Point");
  await commentAt({ page, person }, { x: (box?.x ?? 0) + 60, y: (box?.y ?? 0) + 20 }, "Too slow");
  const { comment } = await ask({ word: "comments", comment: "c1" });
  assert.match(comment.about, /#message-7.*in the frame .*iframe "Cards"/);
  const { count } = await seePicture(browser, comment.screenshots[0].unmarked);
  assert.ok(count("#00ff00") > 1000, "the message is in the picture");
});

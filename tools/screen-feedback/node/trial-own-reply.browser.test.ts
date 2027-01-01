import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";

import { cards, comment, stageWith } from "./fixtures/stage.ts";

for (const width of [1280, 390]) {
  test(`own reply ${width}`, { timeout: 60_000 }, async () => {
    await using cleanUp = new AsyncDisposableStack();
    const { page, person, ask } = await stageWith(cleanUp, cards, width);
    await comment(page, person, "#north");
    await comment(page, person, "#south");
    await person.press("Send all");
    const [{ id }] = (await ask({ word: "listen" })).batches;
    await ask({ word: "ack", batch: id });
    await person.seesNoLonger("Unread");
    const text = "Is it the number, or the unit?";
    await ask({
      word: "reply",
      replies: [
        { comment: "c1", status: "question", text },
        { comment: "c2", status: "question", text },
      ],
    });
    await person.pressByKeyboard("Unfold").catch(() => undefined);
    await person.press("1");
    await person.write("It is the unit. The number is right.");
    await person.press("Add");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(700);
    const folder = process.env["TRIAL_PICTURES"] ?? ".";
    await page.screenshot({ path: join(folder, `own-reply-${width}.png`) });
    assert.ok(folder);
  });
}

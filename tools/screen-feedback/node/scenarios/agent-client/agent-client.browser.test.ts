import assert from "node:assert/strict";
import { test } from "node:test";

import { newProfile } from "../../fixtures/ordinary-browsers.ts";
import { personAt } from "../../fixtures/person.ts";
import { serveWithTool } from "../../fixtures/served-site.ts";
import { middle } from "../../fixtures/stage.ts";
import { inBrowser, pageIn } from "../scenarios.ts";

for (const size of [
  { width: 1280, height: 720 },
  { width: 390, height: 844 },
]) {
  test(
    `a comment from while the server restarts arrives once, at ${size.width} pixels`,
    inBrowser,
    async () => {
      await using cleanUp = new AsyncDisposableStack();
      const site = await serveWithTool(cleanUp, { "/client": pageIn(import.meta.dirname) });
      const page = await (await newProfile("chromium", cleanUp, { viewport: size })).newPage();
      await page.goto(`${site.url}client`);
      await page.evaluate(() => Object.assign(globalThis, { isSamePage: true }));
      const person = await personAt(page);
      await person.press("Point");
      const { x, y } = await middle(page, "#said");
      await person.mark(x, y);
      await person.write("Say which build");
      await site.isAwayDuring(async () => {
        await page.keyboard.press("Control+Enter");
        await person.sees("Not sent yet. Leave this page open.");
      });
      await person.seesNoKey("Send now");
      await person.seesAllSent();
      const { batches } = (await site.ask({ word: "listen" })) as {
        batches: { id: string; comments: unknown[] }[];
      };
      assert.deepEqual(
        batches.map(({ comments }) => comments.length),
        [1],
      );
      await site.ask({ word: "ack", batch: batches[0]?.id ?? "" });
      await site.ask({
        word: "reply",
        replies: [{ comment: "c1", status: "question", text: "By name or by number?" }],
      });
      await person.sees("By name or by number?");
      assert.ok(await page.evaluate(() => Reflect.get(globalThis, "isSamePage")));

      await person.press("Collapse");
      const field = await middle(page, "#field");
      await page.mouse.click(field.x, field.y);
      await page.keyboard.type("Next");
      assert.equal(await page.locator("#field").inputValue(), "Next");
    },
  );
}

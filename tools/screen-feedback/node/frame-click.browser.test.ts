import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Frame, Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";
import { valueAtLast } from "./fixtures/value-at-last.ts";

const rounds = 12;

async function keepBusy(frame: Frame | undefined): Promise<void> {
  await frame?.evaluate(() => {
    setInterval(() => {
      const end = performance.now() + 60;
      while (performance.now() < end) {
        performance.now();
      }
    }, 70);
  });
}
async function seenIn(page: Page): Promise<string> {
  const look = (frame: Frame): Promise<string> =>
    frame.evaluate(() => {
      const heard = JSON.stringify(Reflect.get(globalThis, "heard"));
      return `${document.hasFocus()} ${document.activeElement?.localName} ${heard}`;
    });
  return (await Promise.all(page.frames().map(look))).join(" || ");
}

suite("a click into a frame of a busy page", () => {
  for (const when of ["at once", "once the pointer arrives"]) {
    test(when, { ...inBrowser, timeout: 300_000 }, async () => {
      const wrong: string[] = [];
      for (let round = 0; round < rounds; round += 1) {
        await using cleanUp = new AsyncDisposableStack();
        const { open } = await openLoop(cleanUp);
        const page = await open("/prototype");
        const person = await personAt(page);
        await person.press("Whole page");
        await person.write("One");
        const note = page.frameLocator("iframe").locator("#note");
        await note.waitFor();
        await keepBusy(page.mainFrame());
        if (when !== "at once") {
          const isReached = async (): Promise<boolean> => {
            await note.hover();
            return note.evaluate((field) => field.matches(":hover"));
          };
          assert.equal(await valueAtLast(isReached, true), true);
        }
        await note.click();
        await page.keyboard.type("Mine");
        const words = [await note.inputValue(), await person.words("Comment")];
        process.stderr.write(`SEEN load ${when}: ${words.join(" / ")}\n`);
        if (words[0] !== "Mine") {
          wrong.push(await seenIn(page));
        }
      }
      assert.deepEqual(wrong, []);
    });
  }
});

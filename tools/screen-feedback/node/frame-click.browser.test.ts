import assert from "node:assert/strict";
import { suite, test } from "node:test";

import type { Frame, Page } from "playwright-core";

import { openLoop } from "./fixtures/loop.ts";
import { personAt } from "./fixtures/person.ts";
import { inBrowser } from "./fixtures/stage.ts";

const rounds = 12;
const busyAt = { nobody: [], page: [0], frame: [1], both: [0, 1] } as const;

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

suite("a click into a frame", () => {
  for (const [who, places] of Object.entries(busyAt)) {
    test(`while ${who} is busy`, { ...inBrowser, timeout: 300_000 }, async () => {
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
        await Promise.all(places.map((place) => keepBusy(page.frames()[place])));
        await note.click();
        await page.keyboard.type("Mine");
        const words = [await note.inputValue(), await person.words("Comment")];
        process.stderr.write(`SEEN load ${who}: ${words.join(" / ")}\n`);
        if (words[0] !== "Mine") {
          wrong.push(await seenIn(page));
        }
      }
      assert.deepEqual(wrong, []);
    });
  }
});

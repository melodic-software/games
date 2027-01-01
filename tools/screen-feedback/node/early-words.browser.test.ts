import assert from "node:assert/strict";
import { test } from "node:test";

import { stageAt } from "./fixtures/callouts.ts";
import { inBrowser } from "./fixtures/stage.ts";

const slowdown = 12;
async function isSent(waits: boolean): Promise<boolean> {
  await using cleanUp = new AsyncDisposableStack();
  const { page, person, ask } = await stageAt(cleanUp, "/next");
  await person.press("Point");
  await person.mayMark();
  const box = (await page.locator("h1").boundingBox()) ?? assert.fail("There is no title.");
  const driver = await page.context().newCDPSession(page);
  await driver.send("Emulation.setCPUThrottlingRate", { rate: slowdown });
  await page.mouse.move(box.x - 6, box.y - 6);
  await page.mouse.down();
  await page.mouse.move(box.x + 200, box.y + box.height, { steps: 5 });
  await page.mouse.up();
  if (waits) {
    await person.look(
      (root) =>
        new Promise<void>((resolve) => {
          const look = (): void =>
            root.activeElement?.matches("textarea") ? resolve() : void setTimeout(look, 20);
          look();
        }),
    );
  }
  await page.keyboard.type("Why?");
  await page.keyboard.press("Control+Enter");
  await driver.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  for (let looks = 0; looks < 20; looks++) {
    const { comments, unsentCount } = await ask({ word: "comments" });
    if (comments.length === 1 && unsentCount === 0) {
      return true;
    }
    await page.waitForTimeout(200);
  }
  return false;
}
test("words typed too early", { ...inBrowser, timeout: 300_000 }, async () => {
  const sent = { atOnce: 0, whenHeard: 0 };
  for (let round = 0; round < 8; round++) {
    sent.atOnce += Number(await isSent(false));
    sent.whenHeard += Number(await isSent(true));
  }
  assert.fail(`MEASURED of 8 rounds: ${JSON.stringify(sent)}`);
});

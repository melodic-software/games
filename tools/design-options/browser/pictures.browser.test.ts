import assert from "node:assert/strict";
import { test } from "node:test";

import { inBrowser, openRoundPage, press } from "../node/fixtures/open-round.ts";

function say(name: string, picture: Uint8Array): void {
  const parts =
    Buffer.from(picture)
      .toString("base64")
      .match(/.{1,20000}/g) ?? [];
  for (const [at, part] of parts.entries()) {
    process.stdout.write(`PICTURE ${name} ${at + 1}/${parts.length} ${part}\n`);
  }
}

test("pictures of the player", inBrowser, async (t) => {
  const { page } = await openRoundPage(t);
  await press(page, "2");
  await page
    .locator(".player")
    .first()
    .evaluate((one: HTMLElement) => {
      one.hidden = false;
      const run = one.querySelector("input");
      if (run) {
        run.value = "0.4";
      }
    });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(400);
    say(`player-${colorScheme}`, await page.locator(".player-bar").first().screenshot());
  }
  assert.ok(page.url());
});

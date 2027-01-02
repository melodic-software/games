import assert from "node:assert/strict";
import { test } from "node:test";

import { inBrowser, openPanel } from "./fixtures/open-example.ts";

function say(name: string, picture: Uint8Array): void {
  const parts =
    Buffer.from(picture)
      .toString("base64")
      .match(/.{1,20000}/g) ?? [];
  for (const [at, part] of parts.entries()) {
    process.stdout.write(`PICTURE ${name} ${at + 1}/${parts.length} ${part}\n`);
  }
}

test("pictures of the panel", inBrowser, async (t) => {
  const page = await openPanel(t, { count: 3 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    const numbers = page.locator(".value-panel .number-window input");
    await numbers.first().fill("10");
    await numbers.first().press("Enter");
    await numbers.nth(1).evaluate((one) => one.setAttribute("aria-invalid", "true"));
    await page.locator(".finder input").fill("Value");
    await page.locator(".finder input").hover();
    await page.waitForTimeout(400);
    say(`panel-${colorScheme}`, await page.locator(".value-panel").screenshot());
  }
  assert.ok(page.url());
});

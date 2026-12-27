import assert from "node:assert/strict";
import { test } from "node:test";

import { browserNamed, browserNames } from "@melodic-software/browser-launcher/browsers.ts";
import type { Page } from "playwright-core";

import { address, chromium, withChromium } from "./fixtures/try-page.ts";

test("a program is told which browsers there are when it asks for another one", async () => {
  assert.ok(browserNames().includes(chromium.name));
  await assert.rejects(browserNamed("netscape"), {
    message: /^There is no browser netscape\. Choose from: linux-webkit, local-chromium, /,
  });
});

async function beliefsOf(page: Page): Promise<unknown[]> {
  const isLocked = "document.pointerLockElement === document.body";
  await page.goto(`${address}/pointer-lock.html`);
  await page.click("#lock");
  await page.locator("#locked").waitFor();
  const afterClick = await page.evaluate(isLocked);
  await page.keyboard.press("Escape");
  await page.locator("#released").waitFor();
  return [afterClick, await page.evaluate(isLocked)];
}

test(
  "a page that a program drives by itself cannot take the real mouse",
  withChromium,
  async () => {
    await using cleanUp = new AsyncDisposableStack();
    const browser = await (await browserNamed(chromium.name)).open(cleanUp);
    const context = await browser.newContext();
    assert.deepEqual(await beliefsOf(await browser.newPage()), [true, false]);
    assert.deepEqual(await beliefsOf(await context.newPage()), [true, false]);
  },
);

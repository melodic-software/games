import type { TestContext } from "node:test";

import type { Page } from "playwright-core";

import { onScreen } from "../opening-pages/on-screen.ts";

export const { inBrowser, openPage } = await onScreen(`${import.meta.dirname}/..`);

/**
 * The lighthouse for a test, once its cover has gone up. It notes the keys that reach the page, and
 * holds what the door offers as "parts".
 */
export async function openExample(t: TestContext): Promise<Page> {
  const page = await openPage(t, { width: 1366, height: 768 });
  await page.locator(".curtain.up").waitFor({ state: "attached" });
  await page.evaluate(async () => {
    const heard: string[] = [];
    addEventListener("keydown", ({ key }) => heard.push(key));
    Object.assign(globalThis, { heard, parts: await import(`${location.origin}/index.ts`) });
  });
  return page;
}

export async function heardAfter(page: Page, ...keys: readonly string[]): Promise<string[]> {
  for (const key of keys) {
    await page.keyboard.press(key);
  }
  return page.evaluate(() => Reflect.get(globalThis, "heard").splice(0));
}

import type { TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";

export const { inBrowser, openPage } = await onScreen(`${import.meta.dirname}/../browser`);

/**
 * The lighthouse for a test, once it can be seen. It notes the keys that reach the page, and
 * holds what the door offers as "parts".
 */
export async function openExample(
  t: TestContext,
  size = { width: 1366, height: 768 },
): Promise<Page> {
  const page = await openPage(t, size);
  await page.locator(".controls").waitFor();
  await page.evaluate(async () => {
    const heard: string[] = [];
    addEventListener("keydown", ({ key }) => heard.push(key));
    Object.assign(globalThis, { heard, parts: await import(`${location.origin}/index.ts`) });
  });
  return page;
}

export async function openControls(
  t: TestContext,
  { scale, set = "dark" }: { readonly scale?: number; readonly set?: "light" | "dark" } = {},
): Promise<Page> {
  const page = await openPage(t, {
    width: 1366,
    height: 1000,
    page: "fixtures/controls.html",
    scale,
  });
  await page.emulateMedia({ colorScheme: set });
  await page.locator("body[data-ready]").waitFor({ state: "attached" });
  return page;
}

export async function heardAfter(page: Page, ...keys: readonly string[]): Promise<string[]> {
  for (const key of keys) {
    await page.keyboard.press(key);
  }
  return page.evaluate(() => Reflect.get(globalThis, "heard").splice(0));
}

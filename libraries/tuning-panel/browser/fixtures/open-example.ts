import type { TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";

export const { inBrowser, openPage } = await onScreen(`${import.meta.dirname}/..`);

interface Given {
  readonly width?: number;
  readonly height?: number;
  readonly scale?: number | undefined;
  readonly count: number;
  readonly set?: "light" | "dark";
}

/** The editor without the panel around it, with the same two lists. */
export async function openEditor(t: TestContext): Promise<Page> {
  const size = { width: 1366, height: 768 };
  const page = await openPage(t, { ...size, page: "fixtures/two-lists.html?count=3&alone" });
  await page.locator(".value-list").waitFor();
  return page;
}

/** A panel for a test, with two lists of so many values. */
export async function openPanel(
  t: TestContext,
  { width = 1366, height = 768, scale, count, set = "dark" }: Given,
): Promise<Page> {
  const page = await openPage(t, {
    width,
    height,
    scale,
    page: `fixtures/two-lists.html?count=${count}`,
  });
  await page.emulateMedia({ colorScheme: set });
  await page.locator(".value-panel").waitFor();
  return page;
}

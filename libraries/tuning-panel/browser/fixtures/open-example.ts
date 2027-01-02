import type { TestContext } from "node:test";

import { onScreen, type Page } from "@melodic-software/browser-fixtures";

export const { inBrowser, openPage } = await onScreen(`${import.meta.dirname}/..`);

interface Given {
  readonly width?: number;
  readonly height?: number;
  readonly scale?: number | undefined;
  readonly count: number;
}

/** A panel for a test, with two lists of so many values. */
export async function openPanel(
  t: TestContext,
  { width = 1366, height = 768, scale, count }: Given,
): Promise<Page> {
  const page = await openPage(t, {
    width,
    height,
    scale,
    page: `fixtures/two-lists.html?count=${count}`,
  });
  await page.locator(".value-panel").waitFor();
  return page;
}

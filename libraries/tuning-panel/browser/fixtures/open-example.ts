import type { TestContext } from "node:test";

import { onScreen } from "@melodic-software/design-system/on-screen.ts";
import type { Page } from "playwright-core";

export const { inBrowser, openPage } = await onScreen(`${import.meta.dirname}/..`);

interface Given {
  readonly width?: number;
  readonly height?: number;
  readonly count: number;
}

/** A panel for a test, with two lists of so many values. */
export async function openPanel(
  t: TestContext,
  { width = 1366, height = 768, count }: Given,
): Promise<Page> {
  const page = await openPage(t, { width, height, page: `fixtures/two-lists.html?count=${count}` });
  await page.locator(".value-panel").waitFor();
  return page;
}

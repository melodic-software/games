import { join } from "node:path";

import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import type { Page } from "playwright-core";

import type { CheckedLink } from "../node/generated/checked-link.ts";
import { prepareRequest, visitAll } from "../node/visit-all.ts";
import { type UntilReady, waitForSign, watchLoading } from "../node/wait-for-ready.ts";
import { withBrowsers } from "../node/with-browsers.ts";
import { writePicture } from "../node/write-screenshot.ts";

export interface Given {
  readonly url: string;
  readonly folder: string;
  readonly ready?: string;
  readonly size: string;
  readonly patience: number;
  /** The adapter that the setting names. */
  readonly browser: BrowserAdapter;
}

export async function run(given: Given): Promise<CheckedLink> {
  const { url, folder, ready, size, patience, browser } = given;
  const startedAt = Date.now();
  const request = await prepareRequest({ url, patience, wait: 0 });
  const { patienceMilliseconds } = request;
  const file = join(folder, `${size}.png`);
  let picture: string | undefined;
  let untilReady: UntilReady = async () => undefined;
  const prepare = async (page: Page): Promise<void> => {
    untilReady = ready === undefined ? watchLoading(page) : waitForSign(page, ready);
  };

  return withBrowsers(browser, async (browsers): Promise<CheckedLink> => {
    const errors = await visitAll([{ size, variant: [] }], {
      request: { ...request, prepare },
      browsers,
      mostOpenPages: 1,
      async look({ page }) {
        try {
          await untilReady(patienceMilliseconds);
        } finally {
          writePicture(file, await page.screenshot(), startedAt);
          picture = file;
        }
      },
    });
    return {
      format: "checked-link",
      version: 1,
      ...(errors.length === 0 && { link: url }),
      browser: browser.name,
      ...(picture !== undefined && { picture }),
      errors,
      warnings: [],
    };
  });
}

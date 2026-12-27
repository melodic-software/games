import { join } from "node:path";

import type { Page } from "playwright-core";

import type { BrowserAdapter } from "./browser-adapter.ts";
import type { CheckedLink } from "./generated/checked-link.ts";
import { type UntilReady, waitForSign, watchLoading } from "./until-ready.ts";
import { prepareRequest, visitAll } from "./visit-all.ts";
import { withBrowsers } from "./with-browsers.ts";
import { writePicture } from "./write-picture.ts";

export interface Given {
  readonly url: string;
  readonly folder: string;
  readonly ready?: string;
  readonly size: string;
  readonly patience: number;
  /** The file in ./browsers/ that the setting names. */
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

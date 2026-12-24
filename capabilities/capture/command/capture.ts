import type { BrowserAdapter } from "./browser-adapter.ts";
import { missingHere } from "./failures.ts";
import type { Captured } from "./generated/captured.ts";
import { capturePage } from "./page-capture.ts";
import { type GivenVisits, prepareRequest } from "./visit-all.ts";
import { withBrowsers } from "./with-browsers.ts";

export interface Given extends GivenVisits {
  readonly folder: string;
  readonly size: string;
  /** The file in ./browsers/ that the setting names. */
  readonly browser: BrowserAdapter;
}

const softwareWarning =
  "Drawn in software, so 3D looks and frame times here say nothing about a real graphics card.";

export async function run({ folder, size, browser, ...given }: Given): Promise<Captured> {
  const startedAt = Date.now();
  const request = {
    ...(await prepareRequest(given)),
    folder,
    sizes: [...new Set(size.split(","))],
    startedAt,
  };
  return withBrowsers(browser, async (browsers): Promise<Captured> => {
    const { graphicsCard } = browsers;
    if (browser.needsGraphicsCard && !graphicsCard) {
      throw missingHere(
        `${browser.name} is drawing in software, so its pictures and speed would mislead. Make the graphics card available, or choose another --browser if software is good enough.`,
      );
    }
    return {
      format: "captured",
      version: 1,
      url: request.url,
      browser: browser.name,
      graphicsCard,
      ...(await capturePage(request, browsers)),
      warnings: graphicsCard ? [] : [softwareWarning],
    };
  });
}

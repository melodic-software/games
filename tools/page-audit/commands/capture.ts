import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import { missingHere, wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";

import type { Captured } from "../node/generated/captured.ts";
import type { PageVariants } from "../node/generated/page-variants.ts";
import { capturePage, refuseSharedNames } from "../node/page-capture.ts";
import { firstRepeated } from "../node/repeated.ts";
import { type GivenVisits, prepareRequest } from "../node/visit-all.ts";
import { withBrowsers } from "../node/with-browsers.ts";

export interface Given extends GivenVisits {
  readonly folder: string;
  readonly size: string;
  readonly variants?: PageVariants;
  /** The adapter that the setting names. */
  readonly browser: BrowserAdapter;
  /** Left out, it is the two seconds that the format of the answer promises. */
  readonly measureMilliseconds?: number | undefined;
}

const softwareWarning =
  "Drawn in software, so 3D looks and frame times here say nothing about a real graphics card.";

function refuseRepetitions({ variants }: PageVariants): void {
  const repeated = firstRepeated(variants.map(({ name }) => name));
  if (repeated) {
    throw wrongRequest(`Two variants are called "${repeated}". Give each its own name.`);
  }
  for (const { name, address } of variants) {
    const twice = firstRepeated([...new URLSearchParams(address).keys()]);
    if (twice) {
      throw wrongRequest(
        `The address of the variant "${name}" gives "${twice}" two values, and only one can arrive. Give it one.`,
      );
    }
  }
}

export async function run(given: Given): Promise<Captured> {
  const { folder, size, variants, browser, measureMilliseconds = 2_000, ...asked } = given;
  const startedAt = Date.now();
  if (variants) {
    refuseRepetitions(variants);
  }
  const request = {
    ...(await prepareRequest(asked)),
    folder,
    sizes: [...new Set(size.split(","))],
    variants: variants?.variants,
    measureMilliseconds,
    startedAt,
  };
  refuseSharedNames(request);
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

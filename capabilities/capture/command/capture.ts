import type { BrowserAdapter } from "./browser-adapter.ts";
import { missingHere, wrongRequest } from "./failures.ts";
import type { Captured } from "./generated/captured.ts";
import type { PageVariants } from "./generated/page-variants.ts";
import { capturePage, refuseSharedNames } from "./page-capture.ts";
import { firstRepeated } from "./repeated.ts";
import { type GivenVisits, prepareRequest } from "./visit-all.ts";
import { withBrowsers } from "./with-browsers.ts";

export interface Given extends GivenVisits {
  readonly folder: string;
  readonly size: string;
  readonly variants?: PageVariants;
  /** The file in ./browsers/ that the setting names. */
  readonly browser: BrowserAdapter;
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
  const { folder, size, variants, browser, ...asked } = given;
  const startedAt = Date.now();
  if (variants) {
    refuseRepetitions(variants);
  }
  const request = {
    ...(await prepareRequest(asked)),
    folder,
    sizes: [...new Set(size.split(","))],
    variants: variants?.variants,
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

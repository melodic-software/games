import { globSync } from "node:fs";

import { chromium } from "playwright-core";

/** Also a version that Playwright does not expect, which saves a download. */
export function findNewestChromium(): string | undefined {
  const anyRevision = chromium.executablePath().replace(/(.*)chromium-\d+/, "$1chromium-*");
  return globSync(anyRevision)
    .sort((one, other) => one.localeCompare(other, "en", { numeric: true }))
    .at(-1);
}

/** Why a test is left out that needs Chromium. In CI none is, so a run without it is not green. */
export const whyNoChromium = (): string | false =>
  process.env.CI !== undefined || findNewestChromium() !== undefined
    ? false
    : "Run: npx playwright-core install chromium";

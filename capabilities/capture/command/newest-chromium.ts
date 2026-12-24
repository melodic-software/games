import { globSync } from "node:fs";

import { chromium } from "playwright-core";

/** Also a version that Playwright does not expect, which saves a download. */
export function findNewestChromium(): string | undefined {
  const anyRevision = chromium.executablePath().replace(/chromium-\d+/, "chromium-*");
  return globSync(anyRevision)
    .sort((one, other) => one.localeCompare(other, "en", { numeric: true }))
    .at(-1);
}

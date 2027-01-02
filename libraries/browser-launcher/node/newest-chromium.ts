import { globSync } from "node:fs";

import { chromium } from "playwright-core";

import { missingHere } from "./command-error.ts";
import { installer } from "./install-command.ts";

/** Also a version that Playwright does not expect, which saves a download. */
export function findNewestChromium(): string | undefined {
  const anyRevision = chromium.executablePath().replace(/(.*)chromium-\d+/, "$1chromium-*");
  return globSync(anyRevision)
    .sort((one, other) => one.localeCompare(other, "en", { numeric: true }))
    .at(-1);
}

export function installedChromium(): string {
  const executablePath = findNewestChromium();
  if (!executablePath) {
    throw missingHere(`Chromium is not installed here. Run: ${installer} install chromium`);
  }
  return executablePath;
}

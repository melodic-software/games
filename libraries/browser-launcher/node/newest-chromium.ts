import { globSync } from "node:fs";

import { chromium } from "playwright-core";

const findNewest = (anyRevision: string): string | undefined =>
  globSync(anyRevision)
    .sort((one, other) => one.localeCompare(other, "en", { numeric: true }))
    .at(-1);

/** Also a version that Playwright does not expect, which saves a download. */
export function findNewestChromium({ headed = false } = {}): string | undefined {
  const expected = chromium.executablePath();
  const full = findNewest(expected.replace(/(.*)chromium-\d+/, "$1chromium-*"));
  if (full || headed) {
    return full;
  }
  const headlessShell =
    "$1chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell{,.exe}";
  return findNewest(expected.replace(/(.*)chromium-\d+.*/, headlessShell));
}

export const whyNoChromium = (wanted?: { readonly headed: boolean }): string | false =>
  process.env.CI !== undefined || findNewestChromium(wanted) !== undefined
    ? false
    : "Run: npx playwright-core install chromium";

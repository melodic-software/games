import { globSync } from "node:fs";

import { chromium } from "playwright-core";

import { missingHere } from "./command-error.ts";
import { installer } from "./install-command.ts";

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

export function installedChromium(wishes: { readonly headed?: boolean } = {}): string {
  const executablePath = findNewestChromium(wishes);
  if (!executablePath) {
    throw missingHere(`Chromium is not installed here. Run: ${installer} install chromium`);
  }
  return executablePath;
}

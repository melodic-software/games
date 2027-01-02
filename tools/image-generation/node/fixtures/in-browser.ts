import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import { openToolbox } from "@melodic-software/command-runtime";

/** The tests that need a browser are left out, with this reason, where there is none. */
export const withChromium = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
};

let repository = import.meta.dirname;
while (!existsSync(join(repository, "package-lock.json"))) {
  repository = dirname(repository);
}

/** Every tool of this repository, as a generator or a person finds them. */
export const { call } = await openToolbox(repository);

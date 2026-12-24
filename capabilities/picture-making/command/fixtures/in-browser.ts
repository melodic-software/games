import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { findNewestChromium } from "@melodic-software/capture-command/newest-chromium.ts";
import { openToolbox } from "@melodic-software/toolbox-command/tools.ts";

/** The tests that need a browser are left out, with this reason, where there is none. */
export const withChromium = {
  skip: findNewestChromium() ? false : "Run: npx playwright-core install chromium",
};

let repository = import.meta.dirname;
while (!existsSync(join(repository, "package-lock.json"))) {
  repository = dirname(repository);
}

/** Every tool of this repository, as a maker or a person finds them. */
export const { call } = await openToolbox(repository);

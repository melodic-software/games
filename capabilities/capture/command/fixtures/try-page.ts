import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath } from "node:url";

import type { BrowserAdapter } from "../browser-adapter.ts";
import * as localChromium from "../browsers/local-chromium.ts";
import { type Given, run } from "../capture.ts";
import type { Captured } from "../generated/captured.ts";
import type { PageSteps } from "../generated/page-steps.ts";
import { findNewestChromium } from "../newest-chromium.ts";
import type { Step } from "../steps.ts";
import { serveFixtures } from "./serve.ts";

/** Everything that one test file makes, deleted at its end. */
export const scratch = mkdtempSync(join(tmpdir(), "capture-test-"));
const site = await serveFixtures().catch(() => undefined);
const untilTheEnd = new AsyncDisposableStack();
after(async () => {
  await untilTheEnd.disposeAsync();
  site?.close();
  rmSync(scratch, { recursive: true, force: true });
});

export const address = site?.address ?? "http://localhost:1";

const noNetwork = site ? (false as const) : "This shell may not open a network port";
export const withNetwork = { skip: noNetwork };

function findObstacle(): string | false {
  if (noNetwork) {
    return noNetwork;
  }
  return findNewestChromium()
    ? false
    : "Chromium is not installed here. Run: npx playwright-core install chromium";
}
/** The tests that need a browser are left out, with this reason, where there is none. */
export const withChromium = { skip: findObstacle() };

export const chromium: BrowserAdapter = localChromium;

let opening: ReturnType<BrowserAdapter["open"]> | undefined;
/** One browser for all tests of a file, closed at its end. */
export const chromiumForAll: BrowserAdapter = {
  ...chromium,
  open: () => {
    opening ??= chromium.open(untilTheEnd);
    return opening;
  },
};

export const stepsFrom = (...steps: Step[]): PageSteps => ({
  format: "page-steps",
  version: 1,
  steps,
});

/** Captures a page of this folder, with whatever the test wants to be different. */
export const tryPage = (page: string, different: Partial<Given> = {}): Promise<Captured> =>
  run({
    url: `${address}/${page}`,
    folder: mkdtempSync(join(scratch, "pictures-")),
    size: "640x480",
    wait: 0,
    patience: 10,
    browser: chromiumForAll,
    ...different,
  });

/** A repository that has only this tool, so that a test can ask for it as everybody else does. */
export function newRepository(): string {
  const root = mkdtempSync(join(scratch, "repository-"));
  mkdirSync(join(root, "capabilities"));
  const capability = dirname(dirname(import.meta.dirname));
  symlinkSync(capability, join(root, "capabilities/capture"), "junction");
  return root;
}

export const toolbox = fileURLToPath(
  import.meta.resolve("@melodic-software/toolbox-command/toolbox.ts"),
);

export async function waitUntil(isReached: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200 && !isReached(); tries++) {
    await pause(100);
  }
  assert.ok(isReached());
}

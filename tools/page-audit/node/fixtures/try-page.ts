import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { findPackageJSON } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { after } from "node:test";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import * as localChromium from "@melodic-software/browser-launcher/browsers/local-chromium.ts";
import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import type { Browser } from "playwright-core";

import { type Given, run } from "../../commands/capture.ts";
import type { Captured } from "../generated/captured.ts";
import type { PageSteps } from "../generated/page-steps.ts";
import type { Step } from "../steps.ts";
import { serveFixtures } from "./serve.ts";

// Why: what a test does with the toolbox is no call that a person wants to find in the records.
process.env["OTEL_SDK_DISABLED"] = "true";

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

type Different = Partial<Pick<Browser, "newBrowserCDPSession" | "newContext">>;

/** The browser for all, as one test sees it: with something else in it, and without the pages of the other tests. */
export const chromiumWith = (differenceFrom: (browser: Browser) => Different): BrowserAdapter => ({
  ...chromium,
  open: async (cleanUp) => {
    const browser = await chromiumForAll.open(cleanUp);
    return Object.assign(Object.create(browser), { contexts: () => [] }, differenceFrom(browser));
  },
});

export const stepsFrom = (...steps: Step[]): PageSteps => ({
  format: "page-steps",
  version: 1,
  steps,
});

/** Captures a page of this folder without measuring it for long, and with whatever the test wants to be different. */
export const tryPage = (page: string, different: Partial<Given> = {}): Promise<Captured> =>
  run({
    url: `${address}/${page}`,
    folder: mkdtempSync(join(scratch, "pictures-")),
    size: "640x480",
    wait: 0,
    patience: 10,
    browser: chromiumForAll,
    measureMilliseconds: 100,
    ...different,
  });

function manifestOf(specifier: string, from: string): string {
  const path = findPackageJSON(specifier, from);
  assert.ok(path, `${specifier} has no package.json`);
  return realpathSync(path);
}

function partsOfThisTool(): { top: string; parts: ReadonlySet<string> } {
  const manifest = manifestOf(".", import.meta.url);
  const top = dirname(manifestOf("..", pathToFileURL(manifest).href));
  const { name, dependencies } = JSON.parse(readFileSync(manifest, "utf8"));
  const scope = name.slice(0, name.indexOf("/") + 1);
  const ours = Object.keys(dependencies)
    .filter((one) => one.startsWith(scope))
    .map((one) => manifestOf(one, import.meta.url));
  const partOf = (path: string): string => relative(top, path).split(sep).slice(0, 2).join(sep);
  return { top, parts: new Set([manifest, ...ours].map(partOf)) };
}

/**
 * A repository that has only this tool and the parts of ours that it asks for, each at its real
 * place, so that a test can ask for the tool as everybody else does.
 */
export function newRepository(): string {
  const root = mkdtempSync(join(scratch, "repository-"));
  const { top, parts } = partsOfThisTool();
  for (const part of parts) {
    mkdirSync(join(root, dirname(part)), { recursive: true });
    symlinkSync(join(top, part), join(root, part), "junction");
  }
  return root;
}

export const toolbox = fileURLToPath(
  import.meta.resolve("@melodic-software/command-runner/toolbox.ts"),
);

export async function waitUntil(isReached: () => boolean): Promise<void> {
  for (let tries = 0; tries < 200 && !isReached(); tries++) {
    await pause(100);
  }
  assert.ok(isReached());
}

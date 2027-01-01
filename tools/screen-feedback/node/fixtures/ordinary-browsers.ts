import { existsSync } from "node:fs";
import { after } from "node:test";

import { browserNamed, findNewestChromium } from "@melodic-software/browser-launcher";
import { launchSwept } from "@melodic-software/browser-launcher/temporary-folder.ts";
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  firefox,
  webkit,
} from "playwright-core";

import { noteRoots } from "./person.ts";

const allBrowsers = new AsyncDisposableStack();
after(() => allBrowsers.disposeAsync());

const start = {
  chromium: async () => (await browserNamed("local-chromium")).open(allBrowsers),
  firefox: () => launchSwept(firefox, {}, allBrowsers),
  webkit: () => launchSwept(webkit, {}, allBrowsers),
};
export type Kind = keyof typeof start;
const isInstalled: Readonly<Record<Kind, boolean>> = {
  chromium: findNewestChromium() !== undefined,
  firefox: existsSync(firefox.executablePath()),
  webkit: existsSync(webkit.executablePath()),
};
export const kinds = Object.keys(start) as Kind[];
export const whyNot = (kind: Kind): string | false => {
  const { CI, NEEDS_ALL_BROWSERS } = process.env;
  if (NEEDS_ALL_BROWSERS !== undefined) {
    return false;
  }
  if (CI !== undefined) {
    return "The job Check Browsers runs it.";
  }
  return isInstalled[kind] ? false : `Run: npx playwright-core install ${kind}`;
};

const started = new Map<Kind, Promise<Browser>>();
export async function newProfile(
  kind: Kind,
  cleanUp: AsyncDisposableStack,
  options: BrowserContextOptions = { viewport: { width: 1280, height: 800 } },
): Promise<BrowserContext> {
  const starting = started.get(kind) ?? start[kind]();
  started.set(kind, starting);
  const browser = await starting;
  const context = await browser.newContext(options);
  cleanUp.defer(() => context.close());
  if (kind !== "chromium") {
    await noteRoots(context);
  }
  return context;
}

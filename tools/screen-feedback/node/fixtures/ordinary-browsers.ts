import { existsSync } from "node:fs";
import { after } from "node:test";

import { browserNamed, findNewestChromium } from "@melodic-software/browser-launcher";
import { launchSwept } from "@melodic-software/browser-launcher/temporary-folder.ts";
import { type Browser, type BrowserContext, firefox, webkit } from "playwright-core";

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
/** One job on GitHub has all of them. There a browser that is missing is a mistake, and nothing is left out. */
export const whyNot = (kind: Kind): string | false => {
  const { CI, NEEDS_ALL_BROWSERS } = process.env;
  const isNeeded = NEEDS_ALL_BROWSERS !== undefined || (CI !== undefined && kind === "chromium");
  return isInstalled[kind] || isNeeded ? false : `Run: npx playwright-core install ${kind}`;
};

const started = new Map<Kind, Promise<Browser>>();
/** An own profile in a browser that nobody drives in earnest. */
export async function newProfile(
  kind: Kind,
  cleanUp: AsyncDisposableStack,
): Promise<BrowserContext> {
  const starting = started.get(kind) ?? start[kind]();
  started.set(kind, starting);
  const browser = await starting;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  cleanUp.defer(() => context.close());
  if (kind !== "chromium") {
    await noteRoots(context);
  }
  return context;
}

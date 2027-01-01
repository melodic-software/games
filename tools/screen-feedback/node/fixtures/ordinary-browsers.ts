import { existsSync } from "node:fs";
import { after } from "node:test";

import { browserNamed, findNewestChromium } from "@melodic-software/browser-launcher";
import { launchSwept } from "@melodic-software/browser-launcher/temporary-folder.ts";
import {
  type Browser,
  type BrowserContext,
  type BrowserContextOptions,
  firefox,
  type Page,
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
const { CI, ONLY_BROWSER } = process.env;
export const kinds = (Object.keys(start) as Kind[]).filter(
  (kind) => ONLY_BROWSER === undefined || kind === ONLY_BROWSER,
);
export const whyNot = (kind: Kind): string | false => {
  if (ONLY_BROWSER !== undefined) {
    return false;
  }
  if (CI !== undefined) {
    return "The job Check Browsers runs it.";
  }
  return isInstalled[kind] ? false : `Run: npx playwright-core install ${kind}`;
};

const answerMilliseconds = 3000;
function loadAgainWhenAnswerIsLost(page: Page): void {
  const { goto } = page;
  page.goto = async (...given) => {
    const loading = goto.apply(page, given);
    const isOver = loading.then(
      () => true,
      () => true,
    );
    const isAnswered = page.waitForEvent("response", { timeout: answerMilliseconds }).then(
      () => true,
      () => false,
    );
    return (await Promise.race([isOver, isAnswered])) ? loading : goto.apply(page, given);
  };
}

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
  if (kind === "webkit") {
    context.on("page", loadAgainWhenAnswerIsLost);
  }
  return context;
}

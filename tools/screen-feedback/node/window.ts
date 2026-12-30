import { joinWindowOfPerson, startWindowForPerson } from "@melodic-software/browser-launcher";
import type { BrowserContext, Page } from "playwright-core";

import type { PersonSession } from "../core/contracts.ts";
import { makeScripts, putToolInto, type TabOfPerson } from "./documents.ts";

interface Given {
  readonly openTab: () => PersonSession;
  readonly changed: (tabs: number) => void;
}
interface OpenWindow {
  readonly context: BrowserContext;
  readonly cleanUp: AsyncDisposableStack;
}

/** The browser that the person works in: one of its own, or one that is already there. */
export function windowOfPerson({ openTab, changed }: Given) {
  const scripts = makeScripts();
  const tabs = new Map<Page, Promise<TabOfPerson>>();
  let opened: Promise<OpenWindow> | undefined;
  let lastUsed: Page | undefined;

  function take(page: Page): Promise<TabOfPerson> {
    const known = tabs.get(page);
    if (known !== undefined) {
      return known;
    }
    const used = (): void => {
      lastUsed = page;
    };
    const tab = scripts.then((ready) => putToolInto(page, ready, { person: openTab(), used }));
    tabs.set(page, tab);
    changed(tabs.size);
    page.once("close", () => {
      tabs.delete(page);
      lastUsed = lastUsed === page ? [...tabs.keys()].at(-1) : lastUsed;
      changed(tabs.size);
    });
    page.on("popup", (popup) => void take(popup).catch(tellProblem));
    return tab;
  }

  async function openWindow(join: string | undefined): Promise<OpenWindow> {
    const cleanUp = new AsyncDisposableStack();
    const browser = await (join
      ? joinWindowOfPerson(join, cleanUp)
      : startWindowForPerson(cleanUp));
    browser.once("disconnected", () => {
      opened = undefined;
    });
    if (join) {
      return {
        context: browser.contexts()[0] ?? (await browser.newContext()),
        cleanUp,
      };
    }
    const context = await browser.newContext({ viewport: null });
    context.on("page", (page) => void take(page).catch(tellProblem));
    return { context, cleanUp };
  }

  async function currentWindow(join: string | undefined): Promise<OpenWindow> {
    opened ??= openWindow(join);
    try {
      return await opened;
    } catch (error) {
      opened = undefined;
      throw error;
    }
  }

  return {
    address: (): string | undefined => lastUsed?.url(),
    async show(address: string, join?: string): Promise<{ readonly cameLate: boolean }> {
      const { context } = await currentWindow(join);
      const shown = lastUsed ?? context.pages().find((page) => page.url() === address);
      const page = shown ?? (await context.newPage());
      const isKnown = tabs.has(page);
      await take(page);
      lastUsed = page;
      if (page.url() === address) {
        return { cameLate: !isKnown };
      }
      try {
        await page.goto(address, { waitUntil: "domcontentloaded" });
      } catch (error) {
        if (!shown) {
          await page.close();
        }
        throw error;
      }
      return { cameLate: false };
    },
    async close(): Promise<void> {
      await Promise.allSettled([...tabs.values()].map(async (tab) => (await tab).leave()));
      const last = await opened?.catch(() => undefined);
      await last?.cleanUp.disposeAsync();
    },
  };
}

const tellProblem = (error: unknown): void => void process.stderr.write(`${String(error)}\n`);

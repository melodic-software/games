import {
  joinWindowOfPerson,
  startWindowForPerson,
  type WindowForPerson,
} from "@melodic-software/browser-launcher";
import { goOnceReached } from "@melodic-software/browser-launcher/go-once-reached.ts";
import type { BrowserContext, Page } from "playwright-core";

import type { NewCallout } from "../core/callout.ts";
import type { PersonSession } from "../core/contracts.ts";
import type { Selectors } from "../core/selectors.ts";
import type { Described } from "../core/wire.ts";
import { type Lookup, putToolInto, type TabOfPerson } from "./documents.ts";
import { makeScripts } from "./scripts.ts";

const patienceMilliseconds = 5000;

interface Given {
  readonly openTab: () => PersonSession;
  readonly changed: (tabs: number) => void;
}
type AboutBrowser = Pick<WindowForPerson, "name" | "whyNotWindows">;
interface OpenWindow extends AboutBrowser {
  readonly context: BrowserContext;
  readonly cleanUp: AsyncDisposableStack;
}
export interface Shown extends AboutBrowser {
  /** The page was there before, and was not loaded again. */
  readonly wasOpen: boolean;
}

/** The browser that the person works in: one of its own, or one that is already there. */
export function windowOfPerson({ openTab, changed }: Given) {
  const building = new AsyncDisposableStack();
  const scripts = makeScripts(renew, building);
  const tabs = new Map<Page, Promise<TabOfPerson>>();
  // Why: the scripts of a page that was there before the tool hear the keys first, and the agent is told so.
  const late = new Set<Page>();
  let opened: Promise<OpenWindow> | undefined;
  let joined: string | undefined;
  let lastUsed: Page | undefined;
  let problemOfTool: () => string | undefined = () => undefined;
  let addressOf: WindowForPerson["addressOf"] = (address) => address;

  function renew(): void {
    for (const tab of tabs.values()) {
      tab.then((one) => one.renew()).catch(tellProblem);
    }
  }
  function take(page: Page): Promise<TabOfPerson> {
    const known = tabs.get(page);
    if (known !== undefined) {
      return known;
    }
    const used = (): void => {
      lastUsed = page;
    };
    const shown = (isLate: boolean): void => void late[isLate ? "add" : "delete"](page);
    const person = openTab();
    const tab = scripts.then((ready) => putToolInto(page, ready, { person, used, shown }));
    tabs.set(page, tab);
    changed(tabs.size);
    page.once("close", () => {
      tabs.delete(page);
      late.delete(page);
      lastUsed = lastUsed === page ? [...tabs.keys()].at(-1) : lastUsed;
      changed(tabs.size);
    });
    page.on("popup", (popup) => void take(popup).catch(tellProblem));
    return tab;
  }

  async function openWindow(join: string | undefined): Promise<OpenWindow> {
    const cleanUp = new AsyncDisposableStack();
    const { browser, ...about } = await (join
      ? joinWindow(join, cleanUp)
      : startWindowForPerson(cleanUp));
    ({ addressOf } = about);
    browser.once("disconnected", () => {
      opened = undefined;
    });
    const context = browser.contexts()[0] ?? (await browser.newContext({ viewport: null }));
    if (!join) {
      context.on("page", (page) => void take(page).catch(tellProblem));
    }
    return { ...about, context, cleanUp };
  }

  async function currentWindow(join: string | undefined): Promise<OpenWindow> {
    if (!opened) {
      joined = join;
      opened = openWindow(join);
    }
    try {
      return await opened;
    } catch (error) {
      opened = undefined;
      throw error;
    }
  }

  return {
    ready: scripts.then(({ problem }) => {
      problemOfTool = problem;
    }),
    problemOfTool: (): string | undefined => problemOfTool(),
    address: (): string | undefined => lastUsed?.url(),
    isAt: (address: string): boolean => lastUsed?.url() === addressOf(address),
    frameAt: async (selector: string): Promise<NewCallout["within"]> =>
      (await (lastUsed && tabs.get(lastUsed)))?.frameAt(selector),
    thingsAt: async (all: readonly Selectors[], lookup: Lookup): Promise<Described> =>
      (await (lastUsed && tabs.get(lastUsed)))?.thingsAt(all, lookup) ?? all.map(() => null),
    isLate: (): boolean => lastUsed !== undefined && late.has(lastUsed),
    canJoin: (join: string): boolean => opened === undefined || joined === join,
    async show(given: string, join?: string): Promise<Shown> {
      const { context, name, whyNotWindows } = await currentWindow(join);
      const about = { name, ...(whyNotWindows && { whyNotWindows }) };
      const address = addressOf(given);
      const shown = lastUsed ?? context.pages().find((page) => page.url() === address);
      const page = shown ?? (join ? undefined : emptyPageIn(context)) ?? (await context.newPage());
      const isKnown = tabs.has(page);
      await take(page);
      lastUsed = page;
      if (page.url() === address) {
        if (!isKnown) {
          late.add(page);
        }
        return { ...about, wasOpen: true };
      }
      late.delete(page);
      try {
        const patience = AbortSignal.timeout(patienceMilliseconds);
        await goOnceReached(page, address, { patience, waitUntil: "domcontentloaded" });
      } catch (error) {
        if (!shown) {
          await page.close();
        }
        throw error;
      }
      return { ...about, wasOpen: false };
    },
    async close(): Promise<void> {
      await scripts.catch(() => undefined);
      await building.disposeAsync();
      await Promise.allSettled([...tabs.values()].map(async (tab) => (await tab).leave()));
      const last = await opened?.catch(() => undefined);
      await last?.cleanUp.disposeAsync();
    },
  };
}

const joinWindow = async (
  join: string,
  cleanUp: AsyncDisposableStack,
): Promise<WindowForPerson> => ({
  browser: await joinWindowOfPerson(join, cleanUp),
  name: "The browser that was joined",
  addressOf: (address) => address,
});

// Why: a browser of Windows begins with one, and it would stay beside the page.
const emptyPageIn = (context: BrowserContext): Page | undefined =>
  context.pages().find((page) => page.url() === "about:blank");

const tellProblem = (error: unknown): void => void process.stderr.write(`${String(error)}\n`);

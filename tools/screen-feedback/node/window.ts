import {
  joinWindowOfPerson,
  startWindowForPerson,
  type WindowForPerson,
} from "@melodic-software/browser-launcher";
import { tellAll } from "@melodic-software/browser-launcher/command-error.ts";
import { goOnceReached } from "@melodic-software/browser-launcher/go-once-reached.ts";
import type { BrowserContext, Cookie, Page } from "playwright-core";

import type { NewCallout } from "../core/callout.ts";
import type { PersonSession } from "../core/contracts.ts";
import type { Selectors } from "../core/selectors.ts";
import type { Described } from "../core/wire.ts";
import { type Lookup, putToolInto, type StoredByPage, type TabOfPerson } from "./documents.ts";
import { openTypedWords } from "./page-events.ts";
import { type Build, makeScripts } from "./scripts.ts";

const patienceMilliseconds = 5000;

interface Given {
  readonly build: Build;
  readonly openTab: (closed: AbortSignal) => PersonSession;
  readonly changed: (tabs: number) => void;
}
interface OpenWindow {
  readonly name: string;
  readonly context: BrowserContext;
  readonly cleanUp: AsyncDisposableStack;
}
export interface SignIn {
  readonly cookies: readonly Cookie[];
  readonly stored?: StoredByPage | undefined;
}
export interface Shown {
  readonly name: string;
  readonly wasOpen: boolean;
}

export function windowOfPerson({ build, openTab, changed }: Given) {
  const building = new AsyncDisposableStack();
  const scripts = makeScripts(build, renew, building);
  const tabs = new Map<Page, Promise<TabOfPerson>>();
  const late = new Set<Page>();
  const typed = openTypedWords();
  let opened: Promise<OpenWindow> | undefined;
  let lastCleanUp: Promise<unknown> = Promise.resolve();
  let attachedTo: string | undefined;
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
    const closed = new AbortController();
    const person = openTab(closed.signal);
    const tab = scripts.then((ready) => putToolInto(page, ready, { person, typed, used, shown }));
    tabs.set(page, tab);
    changed(tabs.size);
    page.once("close", () => {
      closed.abort();
      tabs.delete(page);
      late.delete(page);
      lastUsed = lastUsed === page ? [...tabs.keys()].at(-1) : lastUsed;
      changed(tabs.size);
    });
    page.on("popup", (popup) => void take(popup).catch(tellProblem));
    return tab;
  }

  async function openWindow(attach: string | undefined): Promise<OpenWindow> {
    try {
      await using opening = new AsyncDisposableStack();
      const { browser, name, ...about } = await (attach
        ? attachWindow(attach, opening)
        : startWindowForPerson(opening));
      ({ addressOf } = about);
      const context = browser.contexts()[0] ?? (await browser.newContext({ viewport: null }));
      if (!attach) {
        context.on("page", (page) => void take(page).catch(tellProblem));
      }
      const cleanUp = opening.move();
      browser.once("disconnected", () => {
        opened = undefined;
        lastCleanUp = Promise.all([lastCleanUp, cleanUp.disposeAsync().catch(tellProblem)]);
      });
      return { name, context, cleanUp };
    } catch (error) {
      throw tellAll(error);
    }
  }

  async function currentWindow(attach: string | undefined): Promise<OpenWindow> {
    if (!opened) {
      attachedTo = attach;
      opened = openWindow(attach);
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
    url: (): string | undefined => lastUsed?.url(),
    isAt: (url: string): boolean => lastUsed?.url() === addressOf(url),
    scripts,
    async signInAt(url: string): Promise<SignIn | undefined> {
      const shown = await opened?.catch(() => undefined);
      if (!shown) {
        return undefined;
      }
      const [, tab] = [...tabs].find(([page]) => siteOf(page.url()) === siteOf(url)) ?? [];
      const [cookies, stored] = await Promise.all([
        shown.context.cookies(url),
        tab?.then((one) => one.storedHere()),
      ]);
      return { cookies, stored };
    },
    frameAt: async (selector: string): Promise<NewCallout["within"]> =>
      (await (lastUsed && tabs.get(lastUsed)))?.frameAt(selector),
    thingsAt: async (all: readonly Selectors[], lookup: Lookup): Promise<Described> =>
      (await (lastUsed && tabs.get(lastUsed)))?.thingsAt(all, lookup) ?? all.map(() => null),
    isLate: (): boolean => lastUsed !== undefined && late.has(lastUsed),
    canAttach: (attach: string): boolean => opened === undefined || attachedTo === attach,
    async show(given: string, attach?: string): Promise<Shown> {
      const { context, name } = await currentWindow(attach);
      const url = addressOf(given);
      const shown = lastUsed ?? context.pages().find((page) => page.url() === url);
      const page =
        shown ?? (attach ? undefined : emptyPageIn(context)) ?? (await context.newPage());
      const isKnown = tabs.has(page);
      await take(page);
      lastUsed = page;
      if (page.url() === url) {
        if (!isKnown) {
          late.add(page);
        }
        return { name, wasOpen: true };
      }
      late.delete(page);
      try {
        const patience = AbortSignal.timeout(patienceMilliseconds);
        await goOnceReached(page, url, { patience, waitUntil: "domcontentloaded" });
      } catch (error) {
        if (!shown) {
          await page.close();
        }
        throw error;
      }
      return { name, wasOpen: false };
    },
    async close(): Promise<void> {
      await scripts.catch(() => undefined);
      await building.disposeAsync();
      await Promise.allSettled([...tabs.values()].map(async (tab) => (await tab).leave()));
      const last = await opened?.catch(() => undefined);
      await last?.cleanUp.disposeAsync();
      await lastCleanUp;
    },
  };
}

const attachWindow = async (
  attach: string,
  cleanUp: AsyncDisposableStack,
): Promise<WindowForPerson> => ({
  browser: await joinWindowOfPerson(attach, cleanUp),
  name: "The browser that was joined",
  addressOf: (address) => address,
});

function siteOf(url: string): string {
  const { protocol, host } = new URL(url);
  return `${protocol}//${host}`;
}

const emptyPageIn = (context: BrowserContext): Page | undefined =>
  context.pages().find((page) => page.url() === "about:blank");

const tellProblem = (error: unknown): void => void process.stderr.write(`${String(error)}\n`);

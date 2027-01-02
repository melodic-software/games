import { existsSync, lstatSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import type { CDPSession, Page } from "playwright-core";

import type { PersistentProfile } from "../browser-adapter.ts";
import { Failure, missingHere } from "../command-error.ts";
import { openPersistentWindow } from "./open-window.ts";

const ANSWER_LIMIT_MS = 5000;
const CLOSING_LIMIT_MS = 10_000;
const CLEARING_LIMIT_MS = 10_000;
const ASKED_EVERY_MS = 50;
const locks = ["SingletonLock", "lockfile"];

const isLocked = (folder: string): boolean =>
  locks.some((lock) => lstatSync(join(folder, lock), { throwIfNoEntry: false }));

async function closeBrowser(profile: PersistentProfile): Promise<void> {
  await using cleanUp = new AsyncDisposableStack();
  const browser = await openPersistentWindow(profile, cleanUp);
  const session = await browser.newBrowserCDPSession();
  await session.send("Browser.close").catch(() => undefined);
  const deadline = Date.now() + CLOSING_LIMIT_MS;
  while (isLocked(profile.folder)) {
    if (Date.now() > deadline) {
      throw new Failure(1, `A browser still uses ${profile.folder}. Close it, and try again.`);
    }
    await pause(ASKED_EVERY_MS);
  }
}

export async function clearEverything(profile: PersistentProfile): Promise<void> {
  if (isLocked(profile.folder)) {
    await closeBrowser(profile);
  }
  await rm(profile.folder, { recursive: true, force: true, maxRetries: 10 });
}

interface SiteGroup {
  readonly groupingKey: string;
  readonly origins: readonly { readonly origin: string; readonly isPartitioned: boolean }[];
}
interface PagesOfBrowser {
  addWebUiListener(event: string, hear: (groups: readonly SiteGroup[]) => void): void;
  sendWithPromise(message: string): Promise<unknown>;
}
declare const chrome: { send(message: string, given: readonly string[]): void };

type IsOfSite = (host: string) => boolean;

async function listStorage(page: Page, isOfSite: IsOfSite) {
  await page.goto("chrome://settings/content/all");
  const groups = await page.evaluate(async (limit) => {
    const script = "chrome://resources/js/cr.js";
    const { addWebUiListener, sendWithPromise }: PagesOfBrowser = await import(script);
    return new Promise<readonly SiteGroup[] | undefined>((resolve) => {
      setTimeout(resolve, limit);
      addWebUiListener("onStorageListFetched", resolve);
      void sendWithPromise("getAllSites");
    });
  }, ANSWER_LIMIT_MS);
  return groups
    ?.flatMap(({ groupingKey, origins }) => origins.map((one) => ({ ...one, groupingKey })))
    .filter(({ origin }) => isOfSite(new URL(origin).hostname));
}

async function clearInsideOtherSites(page: Page, isOfSite: IsOfSite): Promise<void> {
  const deadline = Date.now() + CLEARING_LIMIT_MS;
  while (true) {
    const listed = await listStorage(page, isOfSite);
    const kept = listed?.filter(({ isPartitioned }) => isPartitioned !== false);
    if (kept?.length === 0) {
      return;
    }
    if (!kept || Date.now() > deadline) {
      throw new Failure(1, "What the site stored inside other sites is still there. Try again.");
    }
    await page.evaluate((all) => {
      for (const { origin, groupingKey } of all) {
        chrome.send("clearPartitionedUsage", [origin, groupingKey]);
      }
    }, kept);
  }
}

async function clearCookies(session: CDPSession, isOfSite: IsOfSite) {
  const { cookies } = await session.send("Storage.getCookies");
  for (const { name, domain, path, partitionKey } of cookies) {
    if (isOfSite(domain)) {
      const own = { name, domain, path, ...(partitionKey && { partitionKey }) };
      await session.send("Network.deleteCookies", own);
    }
  }
}

export async function clearSite(profile: PersistentProfile, host: string): Promise<void> {
  if (!existsSync(profile.folder)) {
    return;
  }
  await using cleanUp = new AsyncDisposableStack();
  const browser = await openPersistentWindow(profile, cleanUp);
  const [page] = browser.contexts().flatMap((context) => context.pages());
  const isOfSite = (one: string): boolean => `.${one.replace(/^\./, "")}`.endsWith(`.${host}`);
  const listed = page && (await listStorage(page, isOfSite));
  if (!listed) {
    throw missingHere(
      `The browser of ${profile.folder} does not tell which sites it keeps. Run clear-browsing-data --all in a shell, or delete the site in the settings of that browser.`,
    );
  }
  const session = await page.context().newCDPSession(page);
  await clearCookies(session, isOfSite);
  for (const { origin } of listed) {
    await session.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  }
  await clearInsideOtherSites(page, isOfSite);
}

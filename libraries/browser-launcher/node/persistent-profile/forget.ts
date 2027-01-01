import { existsSync, lstatSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import type { CDPSession, Page } from "playwright-core";

import type { PersistentProfile } from "../browser-adapter.ts";
import { Failure, missingHere } from "../command-error.ts";
import { openPersistentWindow } from "./open-window.ts";

const ANSWER_LIMIT_MS = 5000;
const CLOSING_LIMIT_MS = 10_000;
const ASKED_EVERY_MS = 50;
const locks = ["SingletonLock", "lockfile"];

async function findWindows(
  { folder, reachPort }: PersistentProfile,
  cleanUp: AsyncDisposableStack,
): Promise<{ close(): Promise<Response> }[]> {
  try {
    const [port = "", path] = readFileSync(join(folder, "DevToolsActivePort"), "utf8").split("\n");
    const address = `http://127.0.0.1:${await reachPort(port, cleanUp)}/json`;
    const ask = (what: string): Promise<Response> =>
      fetch(`${address}/${what}`, { signal: AbortSignal.timeout(ANSWER_LIMIT_MS) });
    const { webSocketDebuggerUrl } = (await (await ask("version")).json()) as {
      webSocketDebuggerUrl: string;
    };
    const windows = (await (await ask("list")).json()) as { id: string }[];
    return webSocketDebuggerUrl.endsWith(`${path}`)
      ? windows.map(({ id }) => ({ close: () => ask(`close/${id}`) }))
      : [];
  } catch {
    return [];
  }
}

const isLocked = (folder: string): boolean =>
  locks.some((lock) => lstatSync(join(folder, lock), { throwIfNoEntry: false }));

async function closeBrowser(profile: PersistentProfile): Promise<void> {
  await using cleanUp = new AsyncDisposableStack();
  const windows = await findWindows(profile, cleanUp);
  void Promise.allSettled(windows.map((window) => window.close()));
  const deadline = Date.now() + CLOSING_LIMIT_MS;
  while (windows.length > 0 && isLocked(profile.folder)) {
    if (Date.now() > deadline) {
      throw new Failure(1, `A browser still uses ${profile.folder}. Close it, and try again.`);
    }
    await pause(ASKED_EVERY_MS);
  }
}

/** Closes every window of the profile, and deletes all that the browser has kept there. */
export async function forgetEverything(profile: PersistentProfile): Promise<void> {
  await closeBrowser(profile);
  await rm(profile.folder, { recursive: true, force: true, maxRetries: 10 });
}

interface SiteGroup {
  readonly origins: readonly { readonly origin: string }[];
}
interface PagesOfBrowser {
  addWebUiListener(event: string, hear: (groups: readonly SiteGroup[]) => void): void;
  sendWithPromise(message: string): Promise<unknown>;
}

async function listOriginsIfTold(page: Page): Promise<string[] | undefined> {
  await page.goto("chrome://settings/content/all");
  return page.evaluate(async (limit) => {
    const script = "chrome://resources/js/cr.js";
    const { addWebUiListener, sendWithPromise }: PagesOfBrowser = await import(script);
    return new Promise<string[] | undefined>((resolve) => {
      setTimeout(resolve, limit);
      addWebUiListener("onStorageListFetched", (groups) =>
        resolve(groups.flatMap(({ origins }) => origins.map(({ origin }) => origin))),
      );
      void sendWithPromise("getAllSites");
    });
  }, ANSWER_LIMIT_MS);
}

async function forgetCookies(session: CDPSession, isOfSite: (host: string) => boolean) {
  const { cookies } = await session.send("Storage.getCookies");
  for (const { name, domain, path, partitionKey } of cookies) {
    if (isOfSite(domain)) {
      const own = { name, domain, path, ...(partitionKey && { partitionKey }) };
      await session.send("Network.deleteCookies", own);
    }
  }
}

/** Forgets one host with the names below it. Windows stay open. */
export async function forgetSite(profile: PersistentProfile, host: string): Promise<void> {
  if (!existsSync(profile.folder)) {
    return;
  }
  await using cleanUp = new AsyncDisposableStack();
  const browser = await openPersistentWindow(profile, cleanUp);
  const [page] = browser.contexts().flatMap((context) => context.pages());
  const origins = page && (await listOriginsIfTold(page));
  if (!origins) {
    throw missingHere(
      `The browser of ${profile.folder} does not tell which sites it keeps. Forget all, or delete the site in the settings of that browser.`,
    );
  }
  const isOfSite = (one: string): boolean => `.${one.replace(/^\./, "")}`.endsWith(`.${host}`);
  const session = await page.context().newCDPSession(page);
  await forgetCookies(session, isOfSite);
  for (const origin of origins.filter((one) => isOfSite(new URL(one).hostname))) {
    await session.send("Storage.clearDataForOrigin", { origin, storageTypes: "all" });
  }
}

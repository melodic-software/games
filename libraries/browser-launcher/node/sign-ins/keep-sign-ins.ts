import { setTimeout as pause } from "node:timers/promises";

import type { Browser, BrowserContext, CDPSession, Cookie } from "playwright-core";

import { giveStorage, readStorage } from "./hidden-tab.ts";
import { isThisComputer, siteAt } from "./kept-sites.ts";
import {
  isKept,
  isSite,
  type Place,
  placesIn,
  readSnapshot,
  type Snapshot,
  type StorageOfSite,
  writeSnapshot,
} from "./snapshots.ts";
import { readLocalStorage, watchPages } from "./watch-pages.ts";

const settleMilliseconds = 200;
const restsPerWork = 9;
const mostRestMilliseconds = 3000;
const lastTurnMilliseconds = 3000;
const webPages = ["http://*", "https://*"];
const nothing: Snapshot = { cookies: [], origins: [] };

export interface Given {
  readonly context: BrowserContext;
  readonly folder: string;
  readonly tell: (problem: string) => void;
}

/**
 * Gives a window the kept sign-ins, and keeps a snapshot of each place where the person changes
 * something. When this returns, the cookies are there. A page waits for the storage of its site.
 */
export async function keepSignIns(given: Given, cleanUp: AsyncDisposableStack): Promise<void> {
  const { context, folder } = given;
  const browser = context.browser() as Browser;
  const known = new Map<Place, string>();
  const storages = new Map<string, StorageOfSite>();
  const told = new Set<string>();
  function tell(problem: string): void {
    if (!told.has(problem)) {
      told.add(problem);
      given.tell(problem);
    }
  }
  async function attempt(work: () => Promise<void>, problem: string): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (browser.isConnected()) {
        tell(`${problem} (${codeOf(error)}).`);
      }
    }
  }

  async function giveCookies(places: readonly Place[]): Promise<void> {
    const given = places.flatMap((place) => {
      const cookies = readSnapshot(folder, place, tell)?.cookies;
      return cookies ? [{ place, cookies }] : [];
    });
    await Promise.all(
      given.map(({ cookies }) =>
        attempt(() => context.addCookies(cookies), "The browser refused a kept sign-in"),
      ),
    );
    const there = await cookiesByDomain(context);
    for (const { place } of given) {
      known.set(place, textOf({ ...nothing, cookies: there.get(place) ?? [] }));
    }
  }

  async function giveSite(site: string): Promise<void> {
    const names = new URL(site).hostname.split(".");
    await giveCookies(names.map((_, index) => names.slice(index).join(".")));
    const snapshot = readSnapshot(folder, site, tell);
    const storage = snapshot?.origins[0] as StorageOfSite | undefined;
    if (storage) {
      await giveStorage(browser, storage);
      storages.set(site, storage);
    }
    if (snapshot) {
      known.set(site, textOf(snapshot));
    }
  }

  function keep(place: Place, snapshot: Snapshot): void {
    const text = textOf(snapshot);
    const before = known.get(place);
    const isForgotten = before !== undefined && !isKept(folder, place);
    if (text !== (before ?? textOf(nothing)) && !isForgotten) {
      writeSnapshot(folder, place, text);
      known.set(place, text);
    }
  }

  function keepStorage({ origin, localStorage, indexedDB }: StorageOfSite): void {
    // Why: a page and Playwright list the same items in another order, and that is no change.
    const inOrder = localStorage.toSorted((one, next) => (one.name < next.name ? -1 : 1));
    const storage = { origin, localStorage: inOrder, indexedDB };
    storages.set(origin, storage);
    const isEmpty = localStorage.length + indexedDB.length === 0;
    keep(origin, { ...nothing, origins: isEmpty ? [] : [storage] });
  }

  async function keepCookies(): Promise<void> {
    const there = await cookiesByDomain(context);
    for (const place of new Set([...known.keys(), ...there.keys()])) {
      if (!isSite(place)) {
        keep(place, { ...nothing, cookies: there.get(place) ?? [] });
      }
    }
  }

  async function keepLocalStorage(site: string, page: CDPSession): Promise<void> {
    const localStorage = await readLocalStorage(page, site);
    keepStorage({ indexedDB: [], ...storages.get(site), origin: site, localStorage });
  }

  async function keepDatabases(site: string): Promise<void> {
    const before = storages.get(site);
    const { indexedDB, localStorage } = await readStorage(browser, site);
    if (!indexedDB) {
      tell("A site stores more than 5 MB in its databases, so these are not kept.");
    }
    const now = storages.get(site);
    keepStorage({
      origin: site,
      localStorage: now && now !== before ? now.localStorage : localStorage,
      indexedDB: indexedDB ?? [],
    });
  }

  await giveCookies(placesIn(folder).filter((place) => !isSite(place)));
  await holdBackPages(browser, (site) =>
    attempt(() => giveSite(site), "The browser refused a kept sign-in"),
  );

  const problem = "Sign-ins are not kept at the moment";
  const pages = new Map<string, CDPSession>();
  const sites = new Set<string>();
  // Why: three kinds of turns, since a busy page answers late, and a database is read slowly.
  const cookies = turnsOf(() => attempt(keepCookies, problem));
  const local = turnsOf(async () => {
    const changed = [...pages];
    pages.clear();
    // Why: a page can be gone by now, and then its site is read in a hidden tab.
    await Promise.all(changed.map(([site, page]) => keepLocalStorage(site, page).catch(() => {})));
  });
  const databases = turnsOf(async () => {
    const changed = [...sites];
    sites.clear();
    await Promise.all(changed.map((site) => attempt(() => keepDatabases(site), problem)));
  }, settleMilliseconds);
  watchPages(context, {
    answered: cookies.ask,
    storedLocally(site, page) {
      pages.set(site, page);
      local.ask();
    },
    storedInDatabase(site) {
      sites.add(site);
      databases.ask();
    },
  });
  cleanUp.defer(async () => {
    await Promise.all([cookies, local, databases].map((turns) => turns.end()));
  });
}

const textOf = (snapshot: Snapshot): string => JSON.stringify(snapshot);

/** What went wrong, without a word of what is kept. */
export const codeOf = (error: unknown): string =>
  (error as NodeJS.ErrnoException).code ?? "unknown reason";

async function cookiesByDomain(context: BrowserContext): Promise<Map<Place, Cookie[]>> {
  const cookies = await context.cookies();
  const byDomain = Map.groupBy(cookies, ({ domain }) => domain.replace(/^\./, ""));
  return new Map([...byDomain].filter(([domain]) => !isThisComputer(domain)));
}

// Why: a route of Playwright never hears of the address that a server sends a page on to.
async function holdBackPages(
  browser: Browser,
  giveSite: (site: string) => Promise<void>,
): Promise<void> {
  const session = await browser.newBrowserCDPSession();
  const visited = new Map<string, Promise<void>>();
  session.on("Fetch.requestPaused", async ({ requestId, request }) => {
    const site = siteAt(request.url);
    if (site) {
      const given = visited.get(site) ?? giveSite(site);
      visited.set(site, given);
      await given;
    }
    // Why: a page can close while it waits.
    await session.send("Fetch.continueRequest", { requestId }).catch(() => undefined);
  });
  const patterns = webPages.map((urlPattern) => ({
    urlPattern,
    resourceType: "Document" as const,
  }));
  await session.send("Fetch.enable", { patterns });
}

function turnsOf(work: () => Promise<void>, settle = 0) {
  const ended = new AbortController();
  let isAsked = false;
  let running: Promise<void> | undefined;
  const rest = (milliseconds: number): Promise<void> =>
    pause(milliseconds, undefined, { ref: false, signal: ended.signal }).catch(() => undefined);

  async function take(): Promise<void> {
    while (isAsked && !ended.signal.aborted) {
      if (settle > 0) {
        await rest(settle);
      }
      isAsked = false;
      const startedAt = performance.now();
      await work();
      await rest(Math.min(restsPerWork * (performance.now() - startedAt), mostRestMilliseconds));
    }
    running = undefined;
  }

  return {
    ask(): void {
      isAsked = true;
      running ??= take();
    },
    async end(): Promise<void> {
      ended.abort();
      const last = Promise.resolve(running).then(work);
      await Promise.race([last, pause(lastTurnMilliseconds, undefined, { ref: false })]);
    },
  };
}

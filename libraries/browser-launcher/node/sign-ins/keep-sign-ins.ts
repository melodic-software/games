import { setTimeout as pause } from "node:timers/promises";

import type { Browser, BrowserContext, CDPSession, Cookie } from "playwright-core";

import { idOf, isSame, nothing, withChanges } from "./changes.ts";
import { giveStorage, readStorage } from "./hidden-tab.ts";
import { isThisComputer, siteAt } from "./kept-sites.ts";
import {
  isSite,
  openFolder,
  type Place,
  placesIn,
  readSnapshot,
  type Snapshot,
  type StorageOfSite,
  stampOf,
  writeSnapshot,
} from "./snapshots.ts";
import { ignoreClosedPage, readLocalStorage, watchPages } from "./watch-pages.ts";

const settleMilliseconds = 200;
const restsPerWork = 9;
const mostRestMilliseconds = 3000;
const lastTurnMilliseconds = 3000;
const mostWaitMilliseconds = 10_000;
const notKept = "Sign-ins are not kept at the moment";
const webPages = ["http://*", "https://*"];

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
  const stamp = openFolder(folder);
  const known = new Map<Place, Snapshot>();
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
    for (const { place, cookies } of given) {
      const ids = new Set(cookies.map(idOf));
      const taken = there.get(place)?.filter((cookie) => ids.has(idOf(cookie))) ?? [];
      known.set(place, { ...nothing, cookies: taken });
    }
  }

  async function giveSite(site: string): Promise<void> {
    await keepCookies();
    const names = new URL(site).hostname.split(".");
    await giveCookies(names.map((_, index) => names.slice(index).join(".")));
    const snapshot = readSnapshot(folder, site, tell);
    const storage = snapshot?.origins[0] as StorageOfSite | undefined;
    if (storage) {
      await giveStorage(browser, storage);
    }
    if (snapshot) {
      known.set(site, snapshot);
    }
  }

  function keep(place: Place, now: Snapshot): void {
    const before = known.get(place) ?? nothing;
    if (isSame(now, before)) {
      return;
    }
    if (stampOf(folder) !== stamp) {
      tell("Sign-ins were forgotten, so this window keeps nothing more. A new window does.");
      return;
    }
    const kept = readSnapshot(folder, place, tell) ?? nothing;
    writeSnapshot(folder, place, JSON.stringify(withChanges(kept, before, now)));
    known.set(place, now);
  }

  const storageOf = (site: string): StorageOfSite =>
    (known.get(site)?.origins[0] as StorageOfSite | undefined) ?? {
      origin: site,
      localStorage: [],
      indexedDB: [],
    };

  function keepStorage(storage: StorageOfSite): void {
    if (!isSame(storage, storageOf(storage.origin))) {
      keep(storage.origin, { ...nothing, origins: [storage] });
    }
  }

  async function keepCookies(): Promise<void> {
    const there = await cookiesByDomain(context);
    for (const place of new Set([...known.keys(), ...there.keys()])) {
      if (!isSite(place)) {
        const now = { ...nothing, cookies: there.get(place) ?? [] };
        await attempt(async () => keep(place, now), notKept);
      }
    }
  }

  async function keepLocalStorage(site: string, page: CDPSession): Promise<void> {
    const localStorage = await readLocalStorage(page, site).catch(() => undefined);
    if (localStorage) {
      keepStorage({ ...storageOf(site), localStorage });
    } else {
      keepLater(site);
    }
  }

  async function keepDatabases(site: string): Promise<void> {
    const before = known.get(site);
    const { indexedDB, localStorage } = await readStorage(browser, site);
    if (!indexedDB) {
      tell("A site stores more than 5 MB in its databases, so these are not kept.");
    }
    const isOlder = known.get(site) !== before;
    keepStorage({
      origin: site,
      localStorage: isOlder ? storageOf(site).localStorage : localStorage,
      indexedDB: indexedDB ?? [],
    });
  }

  await giveCookies(placesIn(folder).filter((place) => !isSite(place)));
  await holdBackEveryHop(browser, (site) =>
    attempt(() => giveSite(site), "The browser refused a kept sign-in"),
  );

  const pages = new Map<string, Set<CDPSession>>();
  const sites = new Set<string>();
  const cookies = turnsOf(() => attempt(keepCookies, notKept));
  const local = turnsOf(async () => {
    const changed = [...pages];
    pages.clear();
    await Promise.all(
      changed.flatMap(([site, all]) =>
        [...all].map((page) => attempt(() => keepLocalStorage(site, page), notKept)),
      ),
    );
  });
  const databases = turnsOf(async () => {
    const changed = [...sites];
    sites.clear();
    await Promise.all(changed.map((site) => attempt(() => keepDatabases(site), notKept)));
  }, settleMilliseconds);
  function keepLater(site: string): void {
    sites.add(site);
    databases.ask();
  }
  watchPages(context, {
    answered: cookies.ask,
    storedLocally(site, page) {
      pages.set(site, (pages.get(site) ?? new Set()).add(page));
      local.ask();
    },
    storedInDatabase: keepLater,
  });
  cleanUp.defer(async () => {
    await Promise.all([cookies.end(), local.end().then(databases.end)]);
  });
}

/** What went wrong, without a word of what is kept. */
export const codeOf = (error: unknown): string =>
  (error as NodeJS.ErrnoException).code ?? "unknown reason";

async function cookiesByDomain(context: BrowserContext): Promise<Map<Place, Cookie[]>> {
  const cookies = await context.cookies();
  const byDomain = Map.groupBy(cookies, ({ domain }) => domain.replace(/^\./, ""));
  return new Map([...byDomain].filter(([domain]) => !isThisComputer(domain)));
}

async function holdBackEveryHop(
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
      await Promise.race([given, pause(mostWaitMilliseconds, undefined, { ref: false })]);
    }
    await session.send("Fetch.continueRequest", { requestId }).catch(ignoreClosedPage);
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

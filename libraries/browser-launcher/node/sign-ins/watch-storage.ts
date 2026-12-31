import type { BrowserContext, CDPSession, Page } from "playwright-core";

import { type Entries, entriesOfLocalStorage, type Scope } from "./entries.ts";
import { siteAt } from "./kept-sites.ts";

const toldBy = "tellOfCookies";
const ownWorld = "sign-ins";
// Why: a cookie that a script sets reaches no server, so no response tells of it.
const listenForCookies = `globalThis.cookieStore?.addEventListener("change", () => ${toldBy}(""))`;

interface Storage {
  readonly securityOrigin?: string;
  readonly storageKey?: string;
  readonly isLocalStorage: boolean;
}

// Why: inside a page of another site, a site has a storage of its own, which no tab of it sees.
function siteOf({ securityOrigin, storageKey, isLocalStorage }: Storage): string | undefined {
  const isWholeSite = storageKey === undefined || storageKey === `${securityOrigin}/`;
  return isLocalStorage && isWholeSite && securityOrigin ? siteAt(securityOrigin) : undefined;
}

export interface StorageOfPages {
  /** What the pages of this site have stored. Nothing where the person never was. */
  readonly localStorageAt: (site: string) => Entries | undefined;
}

/** Says what may have changed, as soon as it has. Nothing is asked while nothing happens. */
export function watchStorage(
  context: BrowserContext,
  changed: (scope: Scope) => void,
): StorageOfPages {
  const local = new Map<string, Map<string, string>>();
  const visited = new Set<string>();

  function changeLocal(storage: Storage, change: (items: Map<string, string>) => void): void {
    const site = siteOf(storage);
    const items = site && local.get(site);
    if (items) {
      change(items);
      changed(`local ${site}`);
    }
  }

  function listenIn(session: CDPSession): void {
    session.on("DOMStorage.domStorageItemAdded", ({ storageId, key, newValue }) =>
      changeLocal(storageId, (items) => items.set(key, newValue)),
    );
    session.on("DOMStorage.domStorageItemUpdated", ({ storageId, key, newValue }) =>
      changeLocal(storageId, (items) => items.set(key, newValue)),
    );
    session.on("DOMStorage.domStorageItemRemoved", ({ storageId, key }) =>
      changeLocal(storageId, (items) => items.delete(key)),
    );
    session.on("DOMStorage.domStorageItemsCleared", ({ storageId }) =>
      changeLocal(storageId, (items) => items.clear()),
    );
    session.on("Storage.indexedDBContentUpdated", ({ origin }) => changedDatabases(origin));
    session.on("Storage.indexedDBListUpdated", ({ origin }) => changedDatabases(origin));
    session.on("Runtime.bindingCalled", ({ name }) => {
      if (name === toldBy) {
        changed("cookies");
      }
    });
  }

  function changedDatabases(origin: string): void {
    const site = siteAt(origin);
    if (site) {
      changed(`databases ${site}`);
    }
  }

  async function arriveAt(session: CDPSession, address: string): Promise<void> {
    const site = siteAt(address);
    if (!site) {
      return;
    }
    await session.send("Storage.trackIndexedDBForOrigin", { origin: site });
    const storageId = { securityOrigin: site, isLocalStorage: true };
    const { entries } = await session.send("DOMStorage.getDOMStorageItems", {
      storageId,
    });
    local.set(site, entriesOfLocalStorage(entries as [string, string][]));
    changed(`local ${site}`);
    const { usageBreakdown } = await session.send("Storage.getUsageAndQuota", {
      origin: site,
    });
    const hasDatabases = usageBreakdown.some(
      ({ storageType, usage }) => storageType === "indexeddb" && usage > 0,
    );
    if (hasDatabases && !visited.has(site)) {
      changedDatabases(site);
    }
    visited.add(site);
  }

  async function follow(page: Page): Promise<void> {
    const session = await context.newCDPSession(page);
    listenIn(session);
    const arrive = (address: string): void =>
      // Why: a page that is already elsewhere has no answer, and its next one arrives here again.
      void arriveAt(session, address).catch(() => undefined);
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) {
        arrive(frame.url());
      }
    });
    await session.send("DOMStorage.enable");
    await session.send("Runtime.enable");
    await session.send("Runtime.addBinding", {
      name: toldBy,
      executionContextName: ownWorld,
    });
    await session.send("Page.enable");
    await session.send("Page.addScriptToEvaluateOnNewDocument", {
      source: listenForCookies,
      worldName: ownWorld,
      runImmediately: true,
    });
    arrive(page.url());
  }

  // Why: a page can close while it is being followed, and then there is nothing to follow.
  const followIfOpen = (page: Page): void => void follow(page).catch(() => undefined);
  context.on("page", followIfOpen);
  context.on("response", () => changed("cookies"));
  context.pages().forEach(followIfOpen);
  return { localStorageAt: (site) => local.get(site) };
}

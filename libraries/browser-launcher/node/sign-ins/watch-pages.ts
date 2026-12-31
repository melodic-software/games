import type { BrowserContext, CDPSession, Page } from "playwright-core";

import { siteAt } from "./kept-sites.ts";
import type { StorageOfSite } from "./snapshots.ts";

interface Storage {
  readonly securityOrigin?: string;
  readonly storageKey?: string;
  readonly isLocalStorage: boolean;
}

export interface Listeners {
  readonly answered: () => void;
  readonly storedLocally: (site: string, page: CDPSession) => void;
  readonly storedInDatabase: (site: string) => void;
}

export const ignoreClosedPage = (): void => undefined;

function siteUnlessEmbedded({
  securityOrigin,
  storageKey,
  isLocalStorage,
}: Storage): string | undefined {
  const isWholeSite = storageKey === undefined || storageKey === `${securityOrigin}/`;
  return isLocalStorage && isWholeSite && securityOrigin ? siteAt(securityOrigin) : undefined;
}

export async function readLocalStorage(
  page: CDPSession,
  site: string,
): Promise<StorageOfSite["localStorage"]> {
  await page.send("DOMStorage.enable");
  const storageId = { securityOrigin: site, isLocalStorage: true };
  const { entries } = await page.send("DOMStorage.getDOMStorageItems", { storageId });
  return entries.map(([name = "", value = ""]) => ({ name, value }));
}

/** Says where something may have changed, as soon as it has. Nothing is asked while nothing happens. */
export function watchPages(context: BrowserContext, listeners: Listeners): void {
  const { answered, storedLocally, storedInDatabase } = listeners;

  async function arriveAt(session: CDPSession, site: string): Promise<void> {
    storedLocally(site, session);
    await session.send("Storage.trackIndexedDBForOrigin", { origin: site });
    const { usageBreakdown } = await session.send("Storage.getUsageAndQuota", { origin: site });
    if (usageBreakdown.some(({ storageType, usage }) => storageType === "indexeddb" && usage > 0)) {
      storedInDatabase(site);
    }
  }

  async function follow(page: Page): Promise<void> {
    const session = await context.newCDPSession(page);
    const stopListeningUntilTheNextRead = (): void =>
      void session.send("DOMStorage.disable").catch(ignoreClosedPage);
    const changeLocal = ({ storageId }: { readonly storageId: Storage }): void => {
      const site = siteUnlessEmbedded(storageId);
      if (site) {
        stopListeningUntilTheNextRead();
        storedLocally(site, session);
      }
    };
    const changeDatabase = ({ origin }: { readonly origin: string }): void => {
      const site = siteAt(origin);
      if (site) {
        storedInDatabase(site);
      }
    };
    session.on("DOMStorage.domStorageItemAdded", changeLocal);
    session.on("DOMStorage.domStorageItemUpdated", changeLocal);
    session.on("DOMStorage.domStorageItemRemoved", changeLocal);
    session.on("DOMStorage.domStorageItemsCleared", changeLocal);
    session.on("Storage.indexedDBContentUpdated", changeDatabase);
    session.on("Storage.indexedDBListUpdated", changeDatabase);
    const arrive = (): void => {
      const site = siteAt(page.url());
      if (site) {
        arriveAt(session, site).catch(ignoreClosedPage);
      }
    };
    page.on("framenavigated", (frame) => {
      if (frame === page.mainFrame()) {
        arrive();
      }
    });
    arrive();
  }

  function followIfOpen(page: Page): void {
    page.on("close", () => {
      const site = siteAt(page.url());
      if (site) {
        storedInDatabase(site);
      }
    });
    follow(page).catch(ignoreClosedPage);
  }
  context.on("page", followIfOpen);
  context.on("response", answered);
  context.pages().forEach(followIfOpen);
}

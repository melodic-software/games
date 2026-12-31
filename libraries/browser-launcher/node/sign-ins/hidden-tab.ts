import { setTimeout as pause } from "node:timers/promises";

import {
  type Browser,
  type BrowserContext,
  type CDPSession,
  type ConnectOverCDPTransport,
  chromium,
} from "playwright-core";

import { pretendPointerLock } from "../fake-pointer-lock.ts";
import type { StorageOfSite } from "./snapshots.ts";

const limitMilliseconds = 10_000;
const mostDatabaseBytes = 5_000_000;

interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly sessionId?: string;
}

const showsTabsOfPerson = "Target.setAutoAttach";
const deletesCookiesOfPerson = "Storage.clearCookies";

function connectOnlyToHiddenTabs(root: CDPSession): ConnectOverCDPTransport {
  const send = (method: string, params?: object): Promise<object> =>
    root.send(method as "Browser.getVersion", params as undefined);
  const leaveOut = new Set([showsTabsOfPerson, deletesCookiesOfPerson]);
  async function answer({ method = "", params }: Message): Promise<object> {
    if (leaveOut.has(method)) {
      return {};
    }
    if (method !== "Target.createTarget") {
      return send(method, params);
    }
    const created = await root.send(method, {
      url: "about:blank",
      ...params,
      background: true,
      hidden: true,
    });
    await root.send("Target.attachToTarget", { targetId: created.targetId });
    return created;
  }
  const transport: ConnectOverCDPTransport = {
    send(message: Message) {
      const { id, sessionId, ...rest } = message;
      if (sessionId) {
        const inside = { sessionId, message: JSON.stringify({ id, ...rest }) };
        root.send("Target.sendMessageToTarget", inside).catch(() => undefined);
        return;
      }
      answer(message).then(
        (result) => transport.onmessage?.({ id, result }),
        ({ message: reason }: Error) => transport.onmessage?.({ id, error: { message: reason } }),
      );
    },
    close() {
      root.detach().catch(() => undefined);
      transport.onclose?.();
    },
  };
  root.on("event", ({ method, params }) => {
    if (method === "Target.receivedMessageFromTarget") {
      const { sessionId, message } = params as { sessionId: string; message: string };
      transport.onmessage?.({ ...JSON.parse(message), sessionId });
    } else if (method === "Target.attachedToTarget") {
      const { targetInfo, ...rest } = params as { targetInfo: object };
      const visibleToPlaywright = { ...targetInfo, type: "page" };
      transport.onmessage?.({ method, params: { ...rest, targetInfo: visibleToPlaywright } });
    } else {
      transport.onmessage?.({ method, params: params ?? {} });
    }
  });
  return transport;
}

async function inHiddenTabs<Result>(
  browser: Browser,
  work: (context: BrowserContext) => Promise<Result>,
): Promise<Result> {
  const root = await browser.newBrowserCDPSession();
  const hidden = await chromium.connectOverCDP(connectOnlyToHiddenTabs(root), {
    noDefaults: true,
  });
  const ended = new AbortController();
  try {
    const tooLate = pause(limitMilliseconds, undefined, {
      signal: ended.signal,
      ref: false,
    });
    const [context] = hidden.contexts();
    if (!context) {
      throw new Error("The browser has no profile");
    }
    return await Promise.race([
      work(context),
      tooLate.then(() => {
        throw new Error("The browser did not answer in time");
      }),
    ]);
  } finally {
    ended.abort();
    await hidden.close();
  }
}

async function openWithoutAskingTheSite(context: BrowserContext, origin: string) {
  const page = await context.newPage();
  await page.addInitScript(pretendPointerLock);
  await page.route("**/*", (route) => route.fulfill({ contentType: "text/html", body: "" }));
  await page.goto(origin);
  return page;
}

export const giveStorage = (browser: Browser, storage: StorageOfSite): Promise<void> =>
  inHiddenTabs(browser, (context) => context.setStorageState({ cookies: [], origins: [storage] }));

/** Without databases where a site keeps so much that these are no sign-ins, but copies of its contents. */
export const readStorage = (
  browser: Browser,
  origin: string,
): Promise<Pick<StorageOfSite, "localStorage"> & { readonly indexedDB?: readonly object[] }> =>
  inHiddenTabs(browser, async (context) => {
    const page = await openWithoutAskingTheSite(context, origin);
    const compressedBytes = await page.evaluate(async () => {
      const used: StorageEstimate & { usageDetails?: { indexedDB?: number } } =
        await navigator.storage?.estimate();
      return used?.usageDetails?.indexedDB ?? 0;
    });
    const isSmall = compressedBytes <= mostDatabaseBytes;
    const { origins } = await context.storageState({ indexedDB: isSmall });
    const state = origins.find((one) => one.origin === origin) as StorageOfSite | undefined;
    const { localStorage = [], indexedDB = [] } = state ?? {};
    const uncompressedBytes = JSON.stringify(indexedDB).length;
    const fits = isSmall && uncompressedBytes <= mostDatabaseBytes;
    return { localStorage, ...(fits && { indexedDB }) };
  });

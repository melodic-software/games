import { setTimeout as pause } from "node:timers/promises";

import {
  type Browser,
  type BrowserContext,
  type CDPSession,
  type ConnectOverCDPTransport,
  chromium,
} from "playwright-core";

import { pretendPointerLock } from "../fake-pointer-lock.ts";
import type { Database, OriginState } from "./entries.ts";

const limitMilliseconds = 10_000;
const mostDatabaseBytes = 5_000_000;

interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly params?: Record<string, unknown>;
  readonly sessionId?: string;
}

// Why: Playwright reads and writes the storage of a site in a tab, which would flash up in the window
// of a person. On this connection each new tab is hidden, and the tabs of the person do not exist.
function hiddenTabsOf(root: CDPSession): ConnectOverCDPTransport {
  const send = (method: string, params?: object): Promise<object> =>
    root.send(method as "Browser.getVersion", params as undefined);
  const leaveOut = new Set([
    "Target.setAutoAttach",
    // Why: Playwright empties the browser before it writes. The person already has cookies in it.
    "Storage.clearCookies",
  ]);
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
      // Why: Chromium calls a hidden tab "other", and Playwright leaves such targets alone.
      const page = { ...targetInfo, type: "page" };
      transport.onmessage?.({ method, params: { ...rest, targetInfo: page } });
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
  const hidden = await chromium.connectOverCDP(hiddenTabsOf(root), {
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

export const restoreSite = (browser: Browser, state: OriginState): Promise<void> =>
  inHiddenTabs(browser, (context) => context.setStorageState({ cookies: [], origins: [state] }));

/** Nothing where a site keeps so much that these are no sign-ins, but copies of its contents. */
export const readDatabases = (
  browser: Browser,
  origin: string,
): Promise<readonly Database[] | undefined> =>
  inHiddenTabs(browser, async (context) => {
    const page = await openWithoutAskingTheSite(context, origin);
    const bytes = await page.evaluate(async () => {
      const used: StorageEstimate & { usageDetails?: { indexedDB?: number } } =
        await navigator.storage?.estimate();
      return used?.usageDetails?.indexedDB ?? 0;
    });
    if (bytes > mostDatabaseBytes) {
      return;
    }
    const { origins } = await context.storageState({ indexedDB: true });
    const state = origins.find((one) => one.origin === origin) as OriginState | undefined;
    return state?.indexedDB ?? [];
  });

/** The pages of the site hear of it, as from another tab. */
export const changeLocalStorage = (
  browser: Browser,
  origin: string,
  changes: readonly {
    readonly name: string;
    readonly value?: string | undefined;
  }[],
): Promise<void> =>
  inHiddenTabs(browser, async (context) => {
    const page = await openWithoutAskingTheSite(context, origin);
    await page.evaluate((all) => {
      for (const { name, value } of all) {
        if (value === undefined) {
          localStorage.removeItem(name);
        } else {
          localStorage.setItem(name, value);
        }
      }
    }, changes);
  });

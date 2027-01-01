import { release } from "node:os";

import { type Browser, chromium } from "playwright-core";

import { startLocalChromium } from "./browsers/local-chromium.ts";
import { openForPerson as openOnWindows } from "./browsers/windows-chrome.ts";
import { addressOnWindows } from "./browsers/windows-host/launcher.ts";

export interface WindowForPerson {
  readonly browser: Browser;
  readonly name: string;
  readonly whyNotWindows?: string;
  readonly addressOf: (address: string) => string;
}

export async function startWindowForPerson(
  cleanUp: AsyncDisposableStack,
): Promise<WindowForPerson> {
  const failures = new Set<string>();
  if (isInWsl()) {
    const own = new AsyncDisposableStack();
    cleanUp.defer(() => own.disposeAsync());
    try {
      const browser = await openOnWindows(own);
      return { browser, name: "Chrome on Windows", addressOf: addressOnWindows };
    } catch (error) {
      failures.add(withoutOtherBrowsers((error as Error).message));
      await own.disposeAsync().catch(({ message }: Error) => failures.add(message));
    }
  }
  const browser = await startLocalChromium({ headless: false, chromiumSandbox: true }, cleanUp);
  const whyNotWindows = [...failures].join(" ");
  return {
    browser,
    name: "Chromium on this computer",
    addressOf: (address) => address,
    ...(whyNotWindows && { whyNotWindows }),
  };
}

const isInWsl = (): boolean => process.platform === "linux" && /microsoft/i.test(release());

const withoutOtherBrowsers = (message: string): string =>
  message
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !sentence.includes("--browser"))
    .join(" ");

export async function joinWindowOfPerson(
  address: string,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  const isDebuggingAddress = /^(?:https?|wss?):/.test(address);
  const browser = await (isDebuggingAddress
    ? chromium.connectOverCDP(address, { noDefaults: true })
    : chromium.connect(address));
  cleanUp.defer(() => browser.close());
  return browser;
}

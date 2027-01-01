import { release } from "node:os";

import { type Browser, chromium } from "playwright-core";

import { startLocalChromium } from "./browsers/local-chromium.ts";
import { openForPerson as openOnWindows } from "./browsers/windows-chrome.ts";
import { addressOnWindows } from "./browsers/windows-host/launcher.ts";

export interface WindowForPerson {
  readonly browser: Browser;
  readonly name: string;
  readonly addressOf: (address: string) => string;
}

export async function startWindowForPerson(
  cleanUp: AsyncDisposableStack,
): Promise<WindowForPerson> {
  if (isInWsl()) {
    const browser = await openOnWindows(cleanUp);
    return { browser, name: "Chrome on Windows", addressOf: addressOnWindows };
  }
  const browser = await startLocalChromium({ headless: false, chromiumSandbox: true }, cleanUp);
  return { browser, name: "Chromium on this computer", addressOf: (address) => address };
}

const isInWsl = (): boolean => process.platform === "linux" && /microsoft/i.test(release());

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

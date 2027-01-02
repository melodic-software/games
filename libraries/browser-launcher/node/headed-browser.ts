import { release } from "node:os";

import { type Browser, chromium } from "playwright-core";

import { startLocalChromium } from "./browsers/local-chromium.ts";
import { openHeaded as openOnWindows } from "./browsers/windows-chrome.ts";
import { addressOnWindows } from "./browsers/windows-host/launcher.ts";

export interface HeadedBrowser {
  readonly browser: Browser;
  readonly name: string;
  readonly addressOf: (address: string) => string;
}

/**
 * A visible browser that a person works in: its pages can take the real mouse. Its profile is
 * temporary and goes away even after `kill -9`. A program that drives a page by itself uses
 * browserNamed. On Windows every program of this computer can control the window through its port,
 * so nobody should sign in to an account there.
 */
export async function startHeadedBrowser(cleanUp: AsyncDisposableStack): Promise<HeadedBrowser> {
  if (isInWsl()) {
    const browser = await openOnWindows(cleanUp);
    return { browser, name: "Chrome on Windows", addressOf: addressOnWindows };
  }
  const browser = await startLocalChromium({ headless: false, chromiumSandbox: true }, cleanUp);
  return { browser, name: "Chromium on this computer", addressOf: (address) => address };
}

const isInWsl = (): boolean => process.platform === "linux" && /microsoft/i.test(release());

/**
 * A browser that runs already. An address with http or ws speaks the debugging protocol of Chromium.
 * Anything else is the endpoint of a Playwright session on this computer: the path of its socket.
 * The browser keeps its settings, and the clean-up only lets go of it.
 */
export async function joinHeadedBrowser(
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

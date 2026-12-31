import { release } from "node:os";

import { type Browser, chromium } from "playwright-core";

import { startLocalChromium } from "./browsers/local-chromium.ts";
import * as windowsChrome from "./browsers/windows-chrome.ts";
import * as windowsEdge from "./browsers/windows-edge.ts";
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
  const onWindows = [
    { name: "Chrome on Windows", openForPerson: windowsChrome.openForPerson },
    { name: "Edge on Windows", openForPerson: windowsEdge.openForPerson },
  ];
  for (const { name, openForPerson } of isInWsl() ? onWindows : []) {
    const own = new AsyncDisposableStack();
    cleanUp.defer(() => own.disposeAsync());
    try {
      return { browser: await openForPerson(own), name, addressOf: addressOnWindows };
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

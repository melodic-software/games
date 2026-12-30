import { release } from "node:os";

import { type Browser, chromium } from "playwright-core";

import { startLocalChromium } from "./browsers/local-chromium.ts";
import * as windowsChrome from "./browsers/windows-chrome.ts";
import * as windowsEdge from "./browsers/windows-edge.ts";
import { addressOnWindows } from "./browsers/windows-host/launcher.ts";

export interface WindowForPerson {
  readonly browser: Browser;
  /** As a person calls it. */
  readonly name: string;
  /** Why it is not one of Windows, although this is WSL. */
  readonly whyNotWindows?: string;
  /** Under which address this browser finds what has the given one here. */
  readonly addressOf: (address: string) => string;
}

/**
 * A visible browser that a person works in: its pages can take the real mouse. Its profile is
 * temporary and goes away even after `kill -9`. On WSL it is Chrome or Edge of Windows, because the
 * other programs of the person run there too, such as one for dictation. A program that drives a page
 * by itself uses browserNamed.
 */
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

// Why: a program that opens a window for a person has no --browser.
const withoutOtherBrowsers = (message: string): string =>
  message
    .split(/(?<=\.)\s+/)
    .filter((sentence) => !sentence.includes("--browser"))
    .join(" ");

/**
 * A browser that is already open. It keeps its settings, and the clean-up only lets go of it.
 * Its address is that of its debugging port, or the endpoint of the Playwright session that opened
 * it. Playwright promises such an endpoint only to its own version.
 */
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

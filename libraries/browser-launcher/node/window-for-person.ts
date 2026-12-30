import { type Browser, chromium } from "playwright-core";

import { startLocalChromium } from "./browsers/local-chromium.ts";

/**
 * A visible browser that a person works in: its pages can take the real mouse. Its profile is
 * temporary and goes away even after `kill -9`. A program that drives a page by itself uses
 * browserNamed.
 */
export const startWindowForPerson = (cleanUp: AsyncDisposableStack): Promise<Browser> =>
  startLocalChromium({ headless: false, chromiumSandbox: true }, cleanUp);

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

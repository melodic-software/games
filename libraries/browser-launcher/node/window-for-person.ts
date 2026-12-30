import { type Browser, chromium } from "playwright-core";

import { startLocalChromium } from "./browsers/local-chromium.ts";

/**
 * A visible browser that a person works in: its pages can take the real mouse. Its profile is
 * temporary and goes away even after `kill -9`. A program that drives a page by itself uses
 * browserNamed.
 */
export const startWindowForPerson = (cleanUp: AsyncDisposableStack): Promise<Browser> =>
  startLocalChromium({ headless: false, chromiumSandbox: true }, cleanUp);

/** A browser that a person started with a debugging address. It keeps its settings, and the clean-up only lets go of it. */
export async function joinWindowOfPerson(
  address: string,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  const browser = await chromium.connectOverCDP(address, { noDefaults: true });
  cleanUp.defer(() => browser.close());
  return browser;
}

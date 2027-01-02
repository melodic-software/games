import { type Browser, type BrowserContext, chromium } from "playwright-core";

import type { BrowserAdapter, HeadedBrowserAdapter } from "./browser-adapter.ts";
import * as localChromium from "./browsers/local-chromium.ts";
import { adapterNamed, browserNames } from "./browsers.ts";
import { Failure, missingHere, wrongRequest } from "./command-error.ts";
import {
  type HeadedBrowserSettings,
  readHeadedBrowserSettings,
} from "./headed-browser-settings.ts";
import { clearEverything, clearSite } from "./persistent-profile/clear.ts";
import { persistentProfile as localProfile } from "./persistent-profile/local-chromium.ts";
import { openPersistentWindow } from "./persistent-profile/open-window.ts";

export interface HeadedBrowser {
  readonly browser: Browser;
  /** The profile of the window. */
  readonly context: BrowserContext;
  /** What people call the browser. */
  readonly name: string;
  /** How this browser reaches an address of this computer. */
  readonly addressOf: (address: string) => string;
}

export interface WishesForWindow {
  /**
   * Opens the window in the persistent profile, where what a person signs in to stays. The program
   * can then read every sign-in there, and so can every program that reaches this computer by its
   * loopback address while a window is open. Only a command that a person starts should ask for it.
   */
  readonly persistentProfile?: boolean;
}

const headedChromium: HeadedBrowserAdapter = {
  name: "Chromium on this computer",
  open: (cleanUp) =>
    localChromium.startLocalProfile({ headless: false, chromiumSandbox: true }, cleanUp),
  persistentProfile: localProfile,
  addressOf: (address) => address,
};

/**
 * A visible browser that a person works in: its pages can take the real mouse. HeadedBrowserSettings
 * says which one. Its window goes away even after `kill -9`, and so does its profile when it is a
 * temporary one.
 *
 * Some sites refuse a browser that a program controls. See joinHeadedBrowser.
 */
export async function startHeadedBrowser(
  cleanUp: AsyncDisposableStack,
  { persistentProfile = false }: WishesForWindow = {},
): Promise<HeadedBrowser> {
  const settings = readHeadedBrowserSettings();
  const isPersistent = persistentProfile && settings.persistentProfile && !makesPlaywrightLog();
  const { browser, choice } = await openFirst(
    await chosenHeadedBrowsers(settings),
    (one, own) =>
      isPersistent ? openPersistentWindow(one.persistentProfile(), own) : one.open(own),
    cleanUp,
  );
  const { name, addressOf } = choice;
  const [context] = browser.contexts();
  if (!context) {
    throw missingHere(`${name} opened no window.`);
  }
  return { browser, context, name, addressOf };
}

const isPlaywrightLogging = (): boolean => /\*|pw/.test(process.env["DEBUG"] ?? "");

function makesPlaywrightLog(): boolean {
  const isLogging = isPlaywrightLogging();
  if (isLogging) {
    process.emitWarning(
      "DEBUG makes Playwright write down what it does, so this window has no sign-ins.",
    );
  }
  return isLogging;
}

async function openFirst(
  choices: readonly HeadedBrowserAdapter[],
  open: (choice: HeadedBrowserAdapter, cleanUp: AsyncDisposableStack) => Promise<Browser>,
  cleanUp: AsyncDisposableStack,
): Promise<{ browser: Browser; choice: HeadedBrowserAdapter }> {
  const reasons = new Set<string>();
  for (const choice of choices) {
    const own = new AsyncDisposableStack();
    cleanUp.defer(() => own.disposeAsync());
    try {
      return { browser: await open(choice, own), choice };
    } catch (error) {
      reasons.add((error as Error).message);
      await own.disposeAsync().catch(({ message }: Error) => reasons.add(message));
    }
  }
  const tried = choices.map(({ name }) => name).join(", ");
  const names = [...(await knownHeadedBrowsers()).keys()].join(", ");
  throw missingHere(
    [
      `No window opened for the person. Tried: ${tried}.`,
      ...reasons,
      `The setting headedBrowsers says which are tried. Choose from: ${names}.`,
    ].join("\n"),
  );
}

async function knownHeadedBrowsers(): Promise<Map<string, HeadedBrowserAdapter>> {
  const adapters: BrowserAdapter[] = await Promise.all(browserNames().map(adapterNamed));
  const others = adapters.flatMap(({ name, headed }) => (headed ? [[name, headed] as const] : []));
  return new Map([[localChromium.name, headedChromium], ...others]);
}

async function chosenHeadedBrowsers({
  headedBrowsers,
}: HeadedBrowserSettings): Promise<HeadedBrowserAdapter[]> {
  const known = await knownHeadedBrowsers();
  return headedBrowsers.map((name) => {
    const browser = known.get(name);
    if (!browser) {
      throw wrongRequest(
        `The setting headedBrowsers names ${name}, which opens no window for a person. Choose from: ${[...known.keys()].join(", ")}.`,
      );
    }
    return browser;
  });
}

/** Clears one host with the names below it, or everything, in each browser that a person can choose. */
export async function clearPersistentProfiles(host?: string): Promise<void> {
  if (isPlaywrightLogging()) {
    throw wrongRequest(
      "DEBUG makes Playwright write down what it does, and with it every sign-in. Clear without DEBUG.",
    );
  }
  const reasons: string[] = [];
  for (const browser of (await knownHeadedBrowsers()).values()) {
    try {
      const profile = browser.persistentProfile();
      await (host === undefined ? clearEverything(profile) : clearSite(profile, host));
    } catch (error) {
      reasons.push(`${browser.name} is not cleared. ${(error as Error).message}`);
    }
  }
  if (reasons.length > 0) {
    throw new Failure(1, reasons.join("\n"));
  }
}

/** A browser that a person started with a debugging address. It keeps its settings, and the clean-up only lets go of it. */
export async function joinHeadedBrowser(
  address: string,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  const browser = await chromium.connectOverCDP(address, { noDefaults: true });
  cleanUp.defer(() => browser.close());
  return browser;
}

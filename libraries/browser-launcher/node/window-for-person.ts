import { type Browser, type BrowserContext, chromium } from "playwright-core";

import type { BrowserAdapter, BrowserForPerson } from "./browser-adapter.ts";
import * as localChromium from "./browsers/local-chromium.ts";
import { adapterNamed, browserNames } from "./browsers.ts";
import { missingHere, wrongRequest } from "./command-error.ts";
import { forgetEverything, forgetSite } from "./persistent-profile/forget.ts";
import { openPersistentWindow } from "./persistent-profile/open-window.ts";
import { readSettingsForPerson, type SettingsForPerson } from "./settings-for-person.ts";

export interface WindowForPerson {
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
   * can then read every sign-in there. Only a command that a person starts should ask for it.
   */
  readonly withSignIns?: boolean;
}

const chromiumForPerson: BrowserForPerson = {
  name: "Chromium on this computer",
  open: (cleanUp) =>
    localChromium.startLocalProfile({ headless: false, chromiumSandbox: true }, cleanUp),
  persistentProfile: localChromium.persistentProfile,
  addressOf: (address) => address,
};

/**
 * A visible browser that a person works in: its pages can take the real mouse. SettingsForPerson
 * says which one. Its window goes away even after `kill -9`, and so does its profile when it is a
 * temporary one.
 *
 * Some sites refuse a browser that a program controls. See joinWindowOfPerson.
 */
export async function startWindowForPerson(
  cleanUp: AsyncDisposableStack,
  { withSignIns = false }: WishesForWindow = {},
): Promise<WindowForPerson> {
  const settings = readSettingsForPerson();
  const isPersistent = withSignIns && settings.keepSignIns && !makesPlaywrightLog();
  const { browser, choice } = await openFirst(
    await browsersOfPerson(settings),
    (one, own) =>
      isPersistent
        ? openPersistentWindow(one.persistentProfile(settings.browserUserDataDir), own)
        : one.open(own),
    cleanUp,
  );
  const { name, addressOf } = choice;
  const [context] = browser.contexts();
  if (!context) {
    throw missingHere(`${name} opened no window.`);
  }
  return { browser, context, name, addressOf };
}

function makesPlaywrightLog(): boolean {
  const isLogging = /\*|pw/.test(process.env["DEBUG"] ?? "");
  if (isLogging) {
    process.emitWarning(
      "DEBUG makes Playwright write down what it does, so this window has no sign-ins.",
    );
  }
  return isLogging;
}

async function openFirst(
  choices: readonly BrowserForPerson[],
  open: (choice: BrowserForPerson, cleanUp: AsyncDisposableStack) => Promise<Browser>,
  cleanUp: AsyncDisposableStack,
): Promise<{ browser: Browser; choice: BrowserForPerson }> {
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
  const names = [...(await browsersForPersons()).keys()].join(", ");
  throw missingHere(
    [
      `No window opened for the person. Tried: ${tried}.`,
      ...reasons,
      `The setting browsersForPerson says which are tried. Choose from: ${names}.`,
    ].join("\n"),
  );
}

async function browsersForPersons(): Promise<Map<string, BrowserForPerson>> {
  const adapters: BrowserAdapter[] = await Promise.all(browserNames().map(adapterNamed));
  const others = adapters.flatMap(({ name, forPerson }) =>
    forPerson ? [[name, forPerson] as const] : [],
  );
  return new Map([[localChromium.name, chromiumForPerson], ...others]);
}

async function browsersOfPerson({
  browsersForPerson,
}: SettingsForPerson): Promise<BrowserForPerson[]> {
  const known = await browsersForPersons();
  return browsersForPerson.map((name) => {
    const browser = known.get(name);
    if (!browser) {
      throw wrongRequest(
        `The setting browsersForPerson names ${name}, which opens no window for a person. Choose from: ${[...known.keys()].join(", ")}.`,
      );
    }
    return browser;
  });
}

/** Forgets one host with the names below it, or everything, in each browser that a person can choose. */
export async function forgetSignIns(host?: string): Promise<void> {
  const { browserUserDataDir: parent } = readSettingsForPerson();
  for (const browser of (await browsersForPersons()).values()) {
    const profile = browser.persistentProfile(parent);
    await (host === undefined ? forgetEverything(profile) : forgetSite(profile, host));
  }
}

/** A browser that a person started with a debugging address. It keeps its settings, and the clean-up only lets go of it. */
export async function joinWindowOfPerson(
  address: string,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  const browser = await chromium.connectOverCDP(address, { noDefaults: true });
  cleanUp.defer(() => browser.close());
  return browser;
}

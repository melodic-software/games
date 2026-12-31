import { release } from "node:os";

import { type Browser, type BrowserContext, chromium } from "playwright-core";

import type { BrowserAdapter, BrowserForPerson } from "./browser-adapter.ts";
import { persistentProfile, startLocalProfile } from "./browsers/local-chromium.ts";
import { addressOnWindows } from "./browsers/windows-host/launcher.ts";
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

const isOnWindows =
  process.platform === "win32" || (process.platform === "linux" && /microsoft/i.test(release()));

const chromiumForPerson: BrowserForPerson = {
  name: "Chromium on this computer",
  open: (cleanUp) => startLocalProfile({ headless: false, chromiumSandbox: true }, cleanUp),
  persistentProfile,
};

/**
 * A visible browser that a person works in: its pages can take the real mouse. On Windows and in WSL
 * it is one of Windows, and SettingsForPerson says which. Its window goes away even after
 * `kill -9`, and so does its profile when it is a temporary one.
 *
 * Some sites refuse a browser that a program controls. See joinWindowOfPerson.
 */
export async function startWindowForPerson(
  cleanUp: AsyncDisposableStack,
  { withSignIns = false }: WishesForWindow = {},
): Promise<WindowForPerson> {
  const settings = readSettingsForPerson(isOnWindows);
  const isPersistent = withSignIns && settings.keepSignIns && !makesPlaywrightLog();
  const { browser, name } = await openFirst(
    await browsersOfPerson(settings),
    (choice, own) =>
      isPersistent
        ? openPersistentWindow(choice.persistentProfile(settings.browserUserDataDir), own)
        : choice.open(own),
    cleanUp,
  );
  const [context] = browser.contexts();
  if (!context) {
    throw missingHere(`${name} opened no window.`);
  }
  const addressOf = isOnWindows ? addressOnWindows : (address: string) => address;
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
): Promise<{ browser: Browser; name: string }> {
  const reasons = new Set<string>();
  for (const choice of choices) {
    const own = new AsyncDisposableStack();
    cleanUp.defer(() => own.disposeAsync());
    try {
      return { browser: await open(choice, own), name: choice.name };
    } catch (error) {
      reasons.add((error as Error).message);
      await own.disposeAsync().catch(({ message }: Error) => reasons.add(message));
    }
  }
  const advice = isOnWindows
    ? ["Repair one of them, or name another in the setting browsersForPerson."]
    : [];
  const tried = choices.map(({ name }) => name).join(", ");
  throw missingHere(
    [`No window opened for the person. Tried: ${tried}.`, ...reasons, ...advice].join("\n"),
  );
}

async function browsersOfWindows(): Promise<Map<string, BrowserForPerson>> {
  const adapters: BrowserAdapter[] = await Promise.all(browserNames().map(adapterNamed));
  return new Map(
    adapters.flatMap(({ name, forPerson }) => (forPerson ? [[name, forPerson] as const] : [])),
  );
}

async function browsersOfPerson({
  browsersForPerson,
}: SettingsForPerson): Promise<BrowserForPerson[]> {
  if (!isOnWindows) {
    return [chromiumForPerson];
  }
  const known = await browsersOfWindows();
  return browsersForPerson.map((name) => {
    const browser = known.get(name);
    if (!browser) {
      throw wrongRequest(
        `The setting browsersForPerson names ${name}, which opens no window on Windows. Choose from: ${[...known.keys()].join(", ")}.`,
      );
    }
    return browser;
  });
}

/** Forgets one host with the names below it, or everything, in each browser that a person can choose. */
export async function forgetSignIns(host?: string): Promise<void> {
  const { browserUserDataDir: parent } = readSettingsForPerson(isOnWindows);
  const browsers = isOnWindows ? (await browsersOfWindows()).values() : [chromiumForPerson];
  for (const browser of browsers) {
    const profile = browser.persistentProfile(parent);
    await (host === undefined ? forgetEverything(profile) : forgetSite(profile, host));
  }
}

/**
 * A browser that a person started. It keeps its settings, and the clean-up only lets go of it. The
 * address is one of connectOverCDP of Playwright. What follows for WSL comes from its documents and
 * code, and nobody has tried it:
 *
 * - `extension://chrome/Default?executablePath=...` should work. The person installs the Playwright
 *   Extension in that profile and picks the tabs. The path is that of Windows below /mnt/c, encoded
 *   for a URL, since Playwright looks for a browser of Linux otherwise.
 * - `remote-debugging://chrome?userDataDir=...` and `http://127.0.0.1:9222` need the mirrored
 *   networking of WSL. Without it, both addresses mean WSL itself. Chrome opens such a port only for
 *   a folder of its own, or after the person allows it at chrome://inspect/#remote-debugging.
 */
export async function joinWindowOfPerson(
  address: string,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  const browser = await chromium.connectOverCDP(address, { noDefaults: true });
  cleanUp.defer(() => browser.close());
  return browser;
}

import { release } from "node:os";

import { type Browser, type BrowserContext, chromium } from "playwright-core";

import type { BrowserAdapter, BrowserForPerson } from "./browser-adapter.ts";
import { startLocalProfile } from "./browsers/local-chromium.ts";
import { addressOnWindows } from "./browsers/windows-host/launcher.ts";
import { adapterNamed, browserNames } from "./browsers.ts";
import { missingHere, wrongRequest } from "./command-error.ts";
import { readSettingsForPerson } from "./settings-for-person.ts";
import { keepSignInsOfPerson } from "./sign-ins/sign-ins-of-person.ts";

export interface WindowForPerson {
  readonly browser: Browser;
  /** The profile of the window. Only its pages have the sign-ins. */
  readonly context: BrowserContext;
  /** What people call the browser. */
  readonly name: string;
  /** How this browser reaches an address of this computer. */
  readonly addressOf: (address: string) => string;
}

/**
 * A visible browser that a person works in: its pages can take the real mouse. In WSL it is one of
 * Windows, and SettingsForPerson says which. Its profile is temporary and goes away even after
 * `kill -9`. What the person signs in to is kept beside it, so it counts in every later window:
 * cookies, localStorage, and IndexedDB up to 5 MB per site. The command forget-sign-ins ends that.
 *
 * Never kept: sessionStorage, which belongs to one tab. Anything of this computer, such as
 * localhost, since projects take turns at its ports. What a page of another site stores inside a
 * page. A sign-in that is bound to one browser, such as by a key that scripts cannot read. A window
 * that is already open gets a sign-in from another one too, but not what is in IndexedDB.
 *
 * Some sites refuse a browser that a program controls. See joinWindowOfPerson.
 */
export async function startWindowForPerson(
  cleanUp: AsyncDisposableStack,
): Promise<WindowForPerson> {
  const { browsersForPerson, keepSignIns } = readSettingsForPerson();
  const { browser, ...about } = await (isInWsl()
    ? openOnWindows(browsersForPerson, cleanUp)
    : openHere(cleanUp));
  const [context] = browser.contexts();
  if (!context) {
    throw missingHere(`${about.name} opened no window.`);
  }
  if (keepSignIns) {
    await keepSignInsOfPerson(context, cleanUp);
  }
  return { browser, context, ...about };
}

type Opened = Omit<WindowForPerson, "context">;

const isInWsl = (): boolean => process.platform === "linux" && /microsoft/i.test(release());

async function openHere(cleanUp: AsyncDisposableStack): Promise<Opened> {
  const options = { headless: false, chromiumSandbox: true };
  const browser = await startLocalProfile(options, cleanUp);
  return {
    browser,
    name: "Chromium on this computer",
    addressOf: (address) => address,
  };
}

async function openOnWindows(
  names: readonly string[],
  cleanUp: AsyncDisposableStack,
): Promise<Opened> {
  const choices = await browsersForPersonNamed(names);
  const reasons = new Set<string>();
  for (const { name, open } of choices) {
    const own = new AsyncDisposableStack();
    cleanUp.defer(() => own.disposeAsync());
    try {
      return {
        browser: await open(own),
        name,
        addressOf: addressOnWindows,
      };
    } catch (error) {
      reasons.add((error as Error).message);
      await own.disposeAsync().catch(({ message }: Error) => reasons.add(message));
    }
  }
  throw missingHere(
    [
      `No window opened for the person. Tried: ${choices.map(({ name }) => name).join(", ")}.`,
      ...reasons,
      "In WSL a person gets a browser of Windows, never one of Linux. Repair one of them, or name another in the setting browsersForPerson.",
    ].join("\n"),
  );
}

async function browsersForPersonNamed(names: readonly string[]): Promise<BrowserForPerson[]> {
  const known = new Map<string, BrowserAdapter>();
  for (const name of browserNames()) {
    known.set(name, await adapterNamed(name));
  }
  return names.map((name) => {
    const browser = known.get(name)?.forPerson;
    if (!browser) {
      const possible = [...known.values()].filter((one) => one.forPerson).map((one) => one.name);
      throw wrongRequest(
        `The setting browsersForPerson names ${name}, which opens no window on Windows. Choose from: ${possible.join(", ")}.`,
      );
    }
    return browser;
  });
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

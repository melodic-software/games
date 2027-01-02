import { join, win32 } from "node:path";

import { type Browser, chromium } from "playwright-core";

import type {
  BrowserAdapter,
  Command,
  HeadedBrowserAdapter,
  PersistentProfile,
} from "../../browser-adapter.ts";
import { findGraphicsCard } from "../../graphics-card.ts";
import { isOnWindows } from "../../is-on-windows.ts";
import {
  addressOnWindows,
  commandOf,
  convertPath,
  findWindows,
  openRelay,
  openRun,
  startOwner,
  waitForAddress,
  whyNotInstalled,
} from "./launcher.ts";
import { readProcessMegabytes } from "./process-memory.ts";

const ownerScript = "run-chromium.ps1";
const reachScript = "reach-browser.ps1";
const startLimitSeconds = 20;

interface Installed {
  readonly name: string;
  readonly brand: string;
  readonly file: string;
}
interface WindowsChromium extends Required<BrowserAdapter> {
  readonly open: (cleanUp: AsyncDisposableStack, program?: string) => Promise<Browser>;
  readonly headed:
    | (HeadedBrowserAdapter & {
        readonly persistentProfile: (parent?: string, hiddenDesktop?: string) => PersistentProfile;
      })
    | undefined;
}
interface Start {
  readonly program?: string | undefined;
  readonly isVisible?: boolean;
}

function readAddress(text: string): { port: string; path: string } | undefined {
  const [port, path] = text.split("\n");
  return port && path ? { port, path } : undefined;
}

/** Chrome on Windows, or a browser that is built from the same source. */
export function windowsChromium({ name, brand, file }: Installed): WindowsChromium {
  async function start(
    { program, isVisible = false }: Start,
    cleanUp: AsyncDisposableStack,
  ): Promise<Browser> {
    const run = openRun([ownerScript], cleanUp);
    const given = ["-File", file, "-Title", brand];
    given.push(...(program ? ["-Program", program] : []), ...(isVisible ? ["-Visible"] : []));
    const owner = startOwner(run, { brand, file: ownerScript, given }, cleanUp);
    const { port, path } = await waitForAddress(
      owner,
      join(run.folder, "profile", "DevToolsActivePort"),
      { seconds: startLimitSeconds, read: readAddress },
    );
    const relayPort = await openRelay(run, { browserPort: port }, cleanUp);
    return chromium.connectOverCDP(
      `ws://127.0.0.1:${relayPort}${path}`,
      isVisible
        ? { noDefaults: true }
        : { artifactsDir: convertPath("-w", join(run.folder, "artifacts")) },
    );
  }
  function persistentProfile(parent?: string, hiddenDesktop?: string): PersistentProfile {
    const folder = win32.join(
      parent ?? win32.join(findWindows().localFolder, "toolbox", "browser-user-data"),
      name,
    );
    function reachBrowser(words: readonly string[], cleanUp: AsyncDisposableStack): Command {
      const run = openRun([reachScript, "firefox/hidden-desktop.cs"], cleanUp);
      const given = [
        "-File",
        file,
        "-Title",
        brand,
        "-Folder",
        folder,
        `-Words:${words.join(" ")}`,
      ];
      given.push(...(hiddenDesktop ? ["-Desktop", hiddenDesktop] : []));
      return commandOf(run, { file: reachScript, given });
    }
    return { folder: convertPath("-u", folder), reachBrowser };
  }
  return {
    name,
    needsGraphicsCard: true,
    findGraphicsCard,
    readProcessMegabytes,
    whyNotHere: () => whyNotInstalled(brand, file),
    open: (cleanUp, program) => start({ program }, cleanUp),
    headed: isOnWindows
      ? {
          name: `${brand} on Windows`,
          open: (cleanUp) => start({ isVisible: true }, cleanUp),
          persistentProfile,
          addressOf: addressOnWindows,
        }
      : undefined,
  };
}

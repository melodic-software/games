import { join } from "node:path";

import { type Browser, chromium } from "playwright-core";

import { acceptTabCapture } from "../../accept-tab-capture.ts";
import type { BrowserAdapter } from "../../browser-adapter.ts";
import { findGraphicsCard } from "../../graphics-card.ts";
import {
  convertPath,
  openRelay,
  openRun,
  startOwner,
  waitForAddress,
  whyNotInstalled,
} from "./launcher.ts";
import { readProcessMegabytes } from "./process-memory.ts";

const ownerScript = "run-chromium.ps1";
const startLimitSeconds = 20;

interface Installed {
  readonly name: string;
  readonly brand: string;
  readonly file: string;
}
interface WindowsChromium extends Required<BrowserAdapter> {
  readonly open: (cleanUp: AsyncDisposableStack, program?: string) => Promise<Browser>;
}

function readAddress(text: string): { port: string; path: string } | undefined {
  const [port, path] = text.split("\n");
  return port && path ? { port, path } : undefined;
}

/** Chrome on Windows, or a browser that is built from the same source. */
export const windowsChromium = ({ name, brand, file }: Installed): WindowsChromium => {
  async function start(
    cleanUp: AsyncDisposableStack,
    { program, option }: { readonly program?: string | undefined; readonly option?: string },
  ): Promise<Browser> {
    const run = openRun([ownerScript], cleanUp);
    const given = [
      ...["-File", file, "-Title", brand],
      ...(program ? ["-Program", program] : []),
      ...(option ? [`-Option:${option}`] : []),
    ];
    const owner = startOwner(run, { brand, file: ownerScript, given }, cleanUp);
    const { port, path } = await waitForAddress(
      owner,
      join(run.folder, "profile", "DevToolsActivePort"),
      { seconds: startLimitSeconds, read: readAddress },
    );
    const relayPort = await openRelay(run, { browserPort: port }, cleanUp);
    return chromium.connectOverCDP(`ws://127.0.0.1:${relayPort}${path}`, {
      artifactsDir: convertPath("-w", join(run.folder, "artifacts")),
    });
  }
  return {
    name,
    needsGraphicsCard: true,
    findGraphicsCard,
    readProcessMegabytes,
    whyNotHere: () => whyNotInstalled(brand, file),
    open: (cleanUp, program) => start(cleanUp, { program }),
    openForTabCapture: (cleanUp) => start(cleanUp, { option: acceptTabCapture }),
  };
};

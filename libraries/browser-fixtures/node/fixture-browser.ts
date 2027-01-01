import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer as createSite } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after } from "node:test";

import { drawInSoftware } from "@melodic-software/browser-launcher/browsers/local-chromium.ts";
import { pretendPointerLock } from "@melodic-software/browser-launcher/fake-pointer-lock.ts";
import { findNewestChromium } from "@melodic-software/browser-launcher/newest-chromium.ts";
import { type Browser, chromium, firefox, type Page } from "playwright-core";
import { createServer, searchForWorkspaceRoot } from "vite";

interface Given {
  readonly width: number;
  readonly height: number;
  readonly page?: string;
}
interface Abilities {
  readonly webGpu?: boolean;
  readonly engine?: "chromium" | "firefox";
  readonly args?: readonly string[];
  readonly firefoxUserPrefs?: Readonly<Record<string, number>>;
}
interface OneTest {
  after(tidy: () => Promise<void>): void;
}

const patienceMilliseconds = 10_000;
const offerWebGpu = "--enable-unsafe-webgpu";
const programs = { chromium: findNewestChromium() ?? "", firefox: firefox.executablePath() };
export async function onScreen(
  folder: string,
  { webGpu = false, engine = "chromium", args = [], firefoxUserPrefs = {} }: Abilities = {},
) {
  const executablePath = programs[engine];
  const untilTheEnd = new AsyncDisposableStack();
  after(() => untilTheEnd.disposeAsync());
  const cacheDir = mkdtempSync(join(tmpdir(), "on-screen-"));
  untilTheEnd.defer(() => rmSync(cacheDir, { recursive: true, force: true }));
  const site = createSite();
  const vite = await createServer({
    configFile: false,
    root: folder,
    cacheDir,
    logLevel: "error",
    optimizeDeps: { noDiscovery: true },
    server: {
      middlewareMode: true,
      ws: { server: site },
      watch: null,
      fs: { allow: [folder, import.meta.dirname].map((one) => searchForWorkspaceRoot(one)) },
    },
  });
  untilTheEnd.defer(() => vite.close());
  site.on("request", vite.middlewares);
  const mayListen = await new Promise<boolean>((resolve) => {
    site.once("error", () => resolve(false));
    site.listen(0, "127.0.0.1", () => resolve(true));
  });
  untilTheEnd.defer(() => {
    site.closeAllConnections();
    site.close();
  });
  let browser: Promise<Browser> | undefined;

  function obstacle(): string | false {
    if (!mayListen) {
      return "This shell may not open a network port";
    }
    return existsSync(executablePath) ? false : `Run: npx playwright-core install ${engine}`;
  }
  async function openPage(
    test: OneTest,
    { width, height, page = "examples/" }: Given,
  ): Promise<Page> {
    if (!browser) {
      browser =
        engine === "firefox"
          ? firefox.launch({ executablePath, firefoxUserPrefs })
          : chromium.launch({
              channel: "chromium",
              executablePath,
              args: [drawInSoftware, ...(webGpu ? [offerWebGpu] : []), ...args],
            });
      untilTheEnd.defer(async () => (await browser)?.close());
    }
    const viewport = { width, height };
    const tab = await (await browser).newPage({ viewport, reducedMotion: "reduce" });
    const errors: Error[] = [];
    tab.on("pageerror", (error) => errors.push(error));
    test.after(async () => {
      await tab.close();
      if (errors.length > 0) {
        throw new AggregateError(errors, errors.map(String).join("\n"));
      }
    });
    tab.setDefaultTimeout(patienceMilliseconds);
    await tab.addInitScript(pretendPointerLock);
    const own = `http://localhost:${(site.address() as AddressInfo).port}/`;
    await tab.goto(new URL(page, own).href);
    return tab;
  }
  return { inBrowser: { skip: obstacle() }, openPage };
}

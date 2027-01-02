import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

import type { Browser, Page } from "playwright-core";

import type { PersistentProfile } from "../browser-adapter.ts";
import { missingHere } from "../command-error.ts";
import { connectToOwnPages, LateWindow } from "./own-pages.ts";

const holderScript = fileURLToPath(import.meta.resolve("./hold-window.ts"));
const attempts = 3;
const usualOpeningLimitMs = 20_000;
const words = [
  "--profile-directory=Toolbox",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-sync",
  "--new-window",
];

/** The clean-up closes what was opened here, and nothing else in this browser. */
export async function openPersistentWindow(
  profile: PersistentProfile,
  cleanUp: AsyncDisposableStack,
  openingLimitMs = usualOpeningLimitMs,
): Promise<Browser> {
  const browser = await openWindow(profile, cleanUp, openingLimitMs);
  const [page] = browser.contexts().flatMap((context) => context.pages());
  if (page) {
    await keepSessionCookies(page);
    await page.goto("about:blank");
  }
  return browser;
}

async function openWindow(
  { reachBrowser }: PersistentProfile,
  cleanUp: AsyncDisposableStack,
  openingLimitMs: number,
): Promise<Browser> {
  for (let attempt = 1; ; attempt += 1) {
    const url = `data:,${randomUUID()}`;
    const own = new AsyncDisposableStack();
    const { program, given, cwd } = reachBrowser([...words, url], own);
    const all = [holderScript, url, String(openingLimitMs), program, ...given];
    const holder = spawn(process.execPath, all, { cwd, detached: true, windowsHide: true });
    const ended = once(holder, "close");
    const left = Promise.withResolvers<void>();
    let complaint = "";
    holder.stderr.on("data", (text) => {
      complaint += text;
    });
    holder.stdin.on("error", () => undefined);
    own.defer(async () => {
      holder.stdin.end();
      await Promise.race([ended, left.promise]);
    });
    try {
      const browser = await connectToOwnPages(holder, url);
      cleanUp.use(own);
      return browser;
    } catch (error) {
      if (error instanceof LateWindow) {
        leave(holder);
        left.resolve();
        await own.disposeAsync();
        throw missingHere(`The browser did not answer within ${openingLimitMs / 1000} seconds.`);
      }
      await own.disposeAsync();
      if (holder.exitCode === 0 || attempt === attempts) {
        throw missingHere(complaint.trim() || (error as Error).message);
      }
    }
  }
}

function leave(holder: ChildProcessWithoutNullStreams): void {
  holder.unref();
  holder.stdout.destroy();
  holder.stderr.destroy();
}

declare const chrome: {
  settingsPrivate: { setPref(key: string, value: number, page: string, done: () => void): void };
};

async function keepSessionCookies(page: Page): Promise<void> {
  const isNewProfile = (await page.context().cookies()).length === 0;
  if (!isNewProfile) {
    return;
  }
  await page.goto("chrome://settings/onStartup");
  await page.evaluate(() => {
    const goOnWhereItStopped = 1;
    return new Promise<void>((resolve) =>
      chrome.settingsPrivate.setPref("session.restore_on_startup", goOnWhereItStopped, "", resolve),
    );
  });
}

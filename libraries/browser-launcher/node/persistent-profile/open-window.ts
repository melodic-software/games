import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

import type { Browser } from "playwright-core";

import type { Command, PersistentProfile } from "../browser-adapter.ts";
import { missingHere } from "../command-error.ts";
import { connectToOwnPages, LateWindow } from "./own-pages.ts";
import { keepSessionCookies, profileDirectory } from "./session-cookies.ts";

const holderScript = fileURLToPath(import.meta.resolve("./hold-window.ts"));
const attempts = 3;
const usualOpeningLimitMs = 20_000;
const words = [
  `--profile-directory=${profileDirectory}`,
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-sync",
  "--new-window",
];

export async function openPersistentWindow(
  profile: PersistentProfile,
  cleanUp: AsyncDisposableStack,
  openingLimitMs = usualOpeningLimitMs,
): Promise<Browser> {
  const browser = await openWindow(profile, cleanUp, openingLimitMs);
  const [page] = browser.contexts().flatMap((context) => context.pages());
  if (page) {
    await keepSessionCookies(page, profile.folder);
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
    const reach = () => reachBrowser([...words, url], own);
    const { program, given, cwd } = await commandFor(reach, own);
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
        await own.disposeAsync().catch(() => undefined);
        throw missingHere(`The browser did not answer within ${openingLimitMs / 1000} seconds.`);
      }
      await own.disposeAsync();
      if (holder.exitCode === 0 || attempt === attempts) {
        throw missingHere(complaint.trim() || (error as Error).message);
      }
    }
  }
}

async function commandFor(make: () => Command, own: AsyncDisposableStack): Promise<Command> {
  try {
    return make();
  } catch (error) {
    await own.disposeAsync();
    throw error;
  }
}

function leave(holder: ChildProcessWithoutNullStreams): void {
  holder.unref();
  holder.stderr.destroy();
}

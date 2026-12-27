import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { Browser, BrowserType, LaunchOptions } from "playwright-core";

const sweepWhenInputCloses =
  'cat; for seconds in 0 1 2 4; do sleep "$seconds"; rm -rf -- "$SWEPT_FOLDER"; done';

export interface SweptFolder {
  readonly folder: string;
  readonly remove: () => Promise<void>;
}

let outside: string | undefined;

/** A new folder that goes away even after `kill -9`. */
export function makeSweptFolder(prefix: string): SweptFolder {
  const folder = mkdtempSync(join(outside ?? tmpdir(), prefix));
  const sweeper = spawn("sh", ["-c", sweepWhenInputCloses], {
    env: { ...process.env, SWEPT_FOLDER: folder },
    stdio: ["pipe", "ignore", "ignore"],
    detached: true,
  });
  sweeper.on("error", () => undefined);
  sweeper.unref();
  return {
    folder,
    async remove() {
      await rm(folder, { recursive: true, force: true, maxRetries: 10 });
      sweeper.kill();
      sweeper.stdin.destroy();
    },
  };
}

const browserFiles = "c-";

let earlierStart: Promise<unknown> = Promise.resolve();

async function startWithin<Started>(folder: string, start: () => Promise<Started>) {
  const usual = process.env["TMPDIR"];
  outside = tmpdir();
  process.env["TMPDIR"] = folder;
  try {
    return await start();
  } finally {
    outside = undefined;
    if (usual === undefined) {
      delete process.env["TMPDIR"];
    } else {
      process.env["TMPDIR"] = usual;
    }
  }
}

/** Starts a browser of this computer. The clean-up closes it and removes all its files. */
export function launchSwept(
  kind: BrowserType,
  options: LaunchOptions,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  let removeFolder = async (): Promise<void> => undefined;
  cleanUp.defer(async () => {
    const browser = await launching.catch(() => undefined);
    await browser?.close();
    await removeFolder();
  });
  const launching = earlierStart.then(() => {
    const { folder, remove } = makeSweptFolder(browserFiles);
    removeFolder = remove;
    return startWithin(folder, () =>
      kind.launch({
        ...options,
        handleSIGINT: false,
        handleSIGTERM: false,
        handleSIGHUP: false,
      }),
    );
  });
  earlierStart = launching.catch(() => undefined);
  return launching;
}

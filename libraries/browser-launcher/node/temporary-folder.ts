import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { signalGroup } from "@melodic-software/process-group";
import type { Browser, LaunchOptions } from "playwright-core";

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
const BROWSER_START_LIMIT_MS = 30_000;

let earlierStart: Promise<unknown> = Promise.resolve();

async function startWithin<Started>(folder: string, start: () => Promise<Started>) {
  const usual = process.env.TMPDIR;
  outside = tmpdir();
  process.env.TMPDIR = folder;
  try {
    return await start();
  } finally {
    outside = undefined;
    if (usual === undefined) {
      delete process.env.TMPDIR;
    } else {
      process.env.TMPDIR = usual;
    }
  }
}

function endBrowserStartingIn(folder: string): void {
  const { stdout } = spawnSync("pgrep", ["-f", "--", folder], { encoding: "utf8" });
  for (const pid of (stdout ?? "").split("\n").filter(Boolean)) {
    signalGroup(Number(pid), "SIGKILL");
  }
}

/** Starts a browser of this computer. The clean-up closes it and removes all its files. */
export function launchSwept(
  launch: (options: LaunchOptions, folder: string) => Promise<Browser>,
  options: LaunchOptions,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  let removeFolder = async (): Promise<void> => undefined;
  let startingIn: string | undefined;
  cleanUp.defer(async () => {
    if (startingIn !== undefined) {
      endBrowserStartingIn(startingIn);
    }
    const browser = await launching.catch(() => undefined);
    await browser?.close();
    await removeFolder();
  });
  const launching = earlierStart.then(() => {
    const { folder, remove } = makeSweptFolder(browserFiles);
    removeFolder = remove;
    startingIn = folder;
    return startWithin(folder, () =>
      launch(
        {
          timeout: BROWSER_START_LIMIT_MS,
          ...options,
          handleSIGINT: false,
          handleSIGTERM: false,
          handleSIGHUP: false,
        },
        folder,
      ),
    ).finally(() => {
      startingIn = undefined;
    });
  });
  earlierStart = launching.catch(() => undefined);
  return launching;
}

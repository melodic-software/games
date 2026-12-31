import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";

import { type Browser, chromium, type LaunchOptions } from "playwright-core";

import type { PersistentProfile } from "../browser-adapter.ts";
import { blockedBySandbox, type Failure, missingHere } from "../command-error.ts";
import { pretendPointerLock } from "../fake-pointer-lock.ts";
import { findGraphicsCard } from "../graphics-card.ts";
import { installer } from "../install-command.ts";
import { findNewestChromium } from "../newest-chromium.ts";
import { launchSwept } from "../temporary-folder.ts";

export const name = "local-chromium";
export const needsGraphicsCard = false;
export const drawInSoftware = "--use-angle=swiftshader";
export { findGraphicsCard };

export function explainFailedStart(log: string): Failure {
  const missingLibrary = /loading shared libraries: ([^:\s]+)/.exec(log)?.[1];
  if (missingLibrary) {
    return missingHere(
      `Chromium needs ${missingLibrary}, which this computer lacks. Run: ${installer} install-deps chromium`,
    );
  }
  const complaint = /\[err\] (?:\[[^\]]*\] )?(.+)/.exec(log)?.[1] ?? log.split("\n")[0] ?? "";
  return blockedBySandbox("Chromium could not start here", complaint);
}

export const open = (cleanUp: AsyncDisposableStack): Promise<Browser> =>
  startLocalChromium({}, cleanUp);

export const startLocalChromium = (
  options: LaunchOptions,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> => start((all) => chromium.launch(all), options, cleanUp);

/**
 * Its first window is open, and every page belongs to one profile, as in a browser that a person
 * starts. Only a visible one lets its pages take the real mouse.
 */
export const startLocalProfile = (
  options: LaunchOptions,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> => start(launchProfile, options, cleanUp);

function stateFolder(): string {
  const given = process.env["XDG_STATE_HOME"] ?? "";
  return isAbsolute(given) ? given : join(homedir(), ".local", "state");
}

const holder = fileURLToPath(import.meta.resolve("../persistent-profile/hold-window.ts"));

/** `parent` is a folder that the person chose for the profiles of all browsers. */
export function persistentProfile(
  parent = join(stateFolder(), "toolbox", "browser-user-data"),
): PersistentProfile {
  const folder = join(parent, name);
  return {
    folder,
    holdWindow({ url, words }) {
      const all = [...words, "--password-store=basic", drawInSoftware];
      const given = [holder, installedChromium(), folder, url, ...all];
      return spawn(process.execPath, given, { detached: true });
    },
    reachPort: (port) => Promise.resolve(Number(port)),
  };
}

function installedChromium(): string {
  const executablePath = findNewestChromium();
  if (!executablePath) {
    throw missingHere(`Chromium is not installed here. Run: ${installer} install chromium`);
  }
  return executablePath;
}

async function launchProfile(options: LaunchOptions): Promise<Browser> {
  const folderOfLaunchSwept = tmpdir();
  const profile = mkdtempSync(join(folderOfLaunchSwept, "profile-"));
  const context = await chromium.launchPersistentContext(profile, { ...options, viewport: null });
  if (options.headless !== false) {
    await context.addInitScript(pretendPointerLock);
  }
  return context.browser() as Browser;
}

async function start(
  launch: (options: LaunchOptions) => Promise<Browser>,
  options: LaunchOptions,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  const launching = launchSwept(
    launch,
    {
      channel: "chromium",
      executablePath: installedChromium(),
      ...options,
      args: [...(options.args ?? []), drawInSoftware],
    },
    cleanUp,
  );
  try {
    return await launching;
  } catch (error) {
    throw explainFailedStart((error as Error).message);
  }
}

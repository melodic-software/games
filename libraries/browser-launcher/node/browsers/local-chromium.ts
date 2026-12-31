import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { type Browser, chromium, type LaunchOptions } from "playwright-core";

import { blockedBySandbox, type Failure, missingHere } from "../command-error.ts";
import { pretendPointerLock } from "../fake-pointer-lock.ts";
import { findGraphicsCard } from "../graphics-card.ts";
import { installer } from "../install-command.ts";
import { findNewestChromium } from "../newest-chromium.ts";
import { launchSwept } from "../temporary-folder.ts";

export const name = "local-chromium";
export const needsGraphicsCard = false;
// Why: In WSL, drawing with the graphics card can crash the graphics driver, and Windows with it.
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

async function launchProfile(options: LaunchOptions): Promise<Browser> {
  // Why: the folder for temporary files is itself one that goes away. See launchSwept.
  const profile = mkdtempSync(join(tmpdir(), "profile-"));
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
  const executablePath = findNewestChromium();
  if (!executablePath) {
    throw missingHere(`Chromium is not installed here. Run: ${installer} install chromium`);
  }
  const launching = launchSwept(
    launch,
    {
      channel: "chromium",
      executablePath,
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

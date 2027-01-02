import { type Browser, chromium, type LaunchOptions } from "playwright-core";

import { acceptTabCapture } from "../accept-tab-capture.ts";
import { blockedBySandbox, type Failure, missingHere } from "../command-error.ts";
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

export const openForTabCapture = (cleanUp: AsyncDisposableStack): Promise<Browser> =>
  startLocalChromium({ args: [acceptTabCapture] }, cleanUp);

export async function startLocalChromium(
  options: LaunchOptions,
  cleanUp: AsyncDisposableStack,
): Promise<Browser> {
  const executablePath = findNewestChromium();
  if (!executablePath) {
    throw missingHere(`Chromium is not installed here. Run: ${installer} install chromium`);
  }
  const launching = launchSwept(
    chromium,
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

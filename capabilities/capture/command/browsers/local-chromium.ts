import { dirname } from "node:path";

import { type Browser, chromium } from "playwright-core";

import { blockedBySandbox, type Failure, missingHere } from "../failures.ts";
import { findNewestChromium } from "../newest-chromium.ts";

export const name = "local-chromium";
export const needsGraphicsCard = false;

const installer = `cd "${dirname(import.meta.dirname)}" && npx playwright-core`;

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

export async function open(cleanUp: AsyncDisposableStack): Promise<Browser> {
  const executablePath = findNewestChromium();
  if (!executablePath) {
    throw missingHere(`Chromium is not installed here. Run: ${installer} install chromium`);
  }
  cleanUp.defer(() =>
    launching.then(
      (browser) => browser.close(),
      () => undefined,
    ),
  );
  const launching = chromium.launch({
    channel: "chromium",
    executablePath,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  try {
    return await launching;
  } catch (error) {
    throw explainFailedStart((error as Error).message);
  }
}

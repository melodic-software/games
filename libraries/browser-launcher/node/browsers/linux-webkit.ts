import { existsSync } from "node:fs";

import { type Browser, webkit } from "playwright-core";

import { missingHere } from "../command-error.ts";
import { installer } from "../install-command.ts";
import { launchSwept } from "../temporary-folder.ts";

export const name = "linux-webkit";
export const needsGraphicsCard = false;
/** WebKit tells every page the same name, whatever draws it. */
export const findGraphicsCard = async (): Promise<null> => null;

function explainFailedStart(error: Error): Error {
  return /missing dependencies|shared libraries/.test(error.message)
    ? missingHere(
        `WebKit needs libraries that this computer lacks. Run: ${installer} install-deps webkit`,
      )
    : error;
}

export async function open(cleanUp: AsyncDisposableStack): Promise<Browser> {
  if (!existsSync(webkit.executablePath())) {
    throw missingHere(`WebKit is not installed here. Run: ${installer} install webkit`);
  }
  try {
    return await launchSwept((options) => webkit.launch(options), {}, cleanUp);
  } catch (error) {
    throw explainFailedStart(error as Error);
  }
}

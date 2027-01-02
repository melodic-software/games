import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Page } from "playwright-core";

export const profileDirectory = "Toolbox";
const GO_ON_WHERE_IT_STOPPED = 1;
const setting = { session: { restore_on_startup: GO_ON_WHERE_IT_STOPPED } };

export function keepSessionCookiesFromStart(folder: string): void {
  const inProfile = join(folder, profileDirectory);
  mkdirSync(inProfile, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(join(inProfile, "Preferences"), JSON.stringify(setting), { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw error;
    }
  }
}

function isSaved(folder: string): boolean {
  return ["Preferences", "Secure Preferences"].some((file) => {
    try {
      const { session } = JSON.parse(readFileSync(join(folder, profileDirectory, file), "utf8"));
      return session?.restore_on_startup === GO_ON_WHERE_IT_STOPPED;
    } catch {
      return false;
    }
  });
}

declare const chrome: {
  settingsPrivate: {
    setPref(key: string, value: number, page: string, done: (isSet: boolean) => void): void;
  };
};

export async function keepSessionCookies(page: Page, folder: string): Promise<void> {
  if (isSaved(folder)) {
    return;
  }
  await page.goto("chrome://settings/onStartup");
  const isSet = await page.evaluate(
    (value) =>
      new Promise<boolean>((resolve) =>
        chrome.settingsPrivate.setPref("session.restore_on_startup", value, "", resolve),
      ),
    GO_ON_WHERE_IT_STOPPED,
  );
  if (!isSet) {
    process.emitWarning(
      "This browser does not let its settings be changed, so a sign-in that counts for one session ends with the browser.",
    );
  }
}

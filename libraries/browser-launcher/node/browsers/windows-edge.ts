import { type Browser, chromium } from "playwright-core";

import { missingHere } from "../command-error.ts";
import { findGraphicsCard } from "../graphics-card.ts";

export const name = "windows-edge";
export const needsGraphicsCard = false;
export { findGraphicsCard };

export function whyNotHere(): string | undefined {
  const { RUNNER_ENVIRONMENT: runner } = process.env;
  return process.platform === "win32" && runner === "github-hosted"
    ? undefined
    : "Edge opens only on a Windows machine of GitHub: by itself it signs a new profile in with the Windows account of this computer. The job Check Edge on GitHub tests pages in it. Here, use another browser.";
}

export async function open(cleanUp: AsyncDisposableStack): Promise<Browser> {
  const reason = whyNotHere();
  if (reason !== undefined) {
    throw missingHere(reason);
  }
  const launching = chromium.launch({
    channel: "msedge",
    headless: true,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  cleanUp.defer(async () => {
    const browser = await launching.catch(() => undefined);
    await browser?.close();
  });
  return launching;
}

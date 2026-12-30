import { setTimeout as pause } from "node:timers/promises";

import type { Page } from "playwright-core";

const triedEveryMilliseconds = 50;
const refused = /CONNECTION_REFUSED/;
const interrupted = /interrupted by another navigation/;

/** Whether somebody serves this address, as seen from here. */
export async function answers(url: string, signal: AbortSignal): Promise<boolean> {
  try {
    const { body } = await fetch(url, { signal, redirect: "manual" });
    await body?.cancel();
    return true;
  } catch {
    return false;
  }
}

/**
 * Opens an address in a browser that may be on Windows. Windows reaches a port that was just opened in
 * WSL up to a second later than WSL does.
 */
export async function goOnceReached(
  page: Page,
  address: string,
  { patience, ...options }: { patience: AbortSignal } & Parameters<Page["goto"]>[1],
): Promise<void> {
  let refusal: unknown;
  for (;;) {
    try {
      await page.goto(address, options);
      return;
    } catch (error) {
      const { message } = error as Error;
      // Why: the browser's own page about a refusal can interrupt the next try, and hide the cause.
      refusal = refused.test(message) ? error : interrupted.test(message) && refusal;
      if (!refusal) {
        throw error;
      }
      if (!(await answers(address, patience))) {
        throw refusal;
      }
      await pause(triedEveryMilliseconds);
    }
  }
}

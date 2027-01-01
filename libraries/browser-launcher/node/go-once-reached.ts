import { setTimeout as pause } from "node:timers/promises";

import type { Page } from "playwright-core";

const triedEveryMilliseconds = 50;
const refused = /CONNECTION_REFUSED/;
const interrupted = /interrupted by another navigation/;

function placesOf(url: string): string[] {
  const place = URL.parse(url);
  if (!place?.hostname.endsWith(".localhost")) {
    return [url];
  }
  place.hostname = "127.0.0.1";
  return [url, place.href];
}

export async function answers(url: string, signal: AbortSignal): Promise<boolean> {
  const found = new AbortController();
  const ask = async (place: string): Promise<void> => {
    const { body } = await fetch(place, {
      signal: AbortSignal.any([signal, found.signal]),
      redirect: "manual",
    });
    await body?.cancel();
  };
  try {
    await Promise.any(placesOf(url).map(ask));
    return true;
  } catch {
    return false;
  } finally {
    found.abort();
  }
}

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

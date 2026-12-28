import type { Page, Request } from "playwright-core";

import { secondMilliseconds } from "./page-server.ts";

const quietMilliseconds = 1000;
const openEnded = new Set(["eventsource", "websocket", "media"]);

/** Settled when the page is ready, and refused with a sentence when that takes too long. */
export type UntilReady = (patienceMilliseconds: number) => Promise<void>;

/** Listens from before the page is opened. Ready is when nothing has been loading for a second. */
export function watchLoading(page: Page): UntilReady {
  const loading = new Set<Request>();
  let changed = (): void => undefined;
  page.on("request", (request) => {
    if (!openEnded.has(request.resourceType())) {
      loading.add(request);
      changed();
    }
  });
  const end = (request: Request): void => {
    if (loading.delete(request)) {
      changed();
    }
  };
  page.on("requestfinished", end);
  page.on("requestfailed", end);

  return async (patienceMilliseconds) => {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    let quiet: NodeJS.Timeout | undefined;
    const waitForQuiet = (): void => {
      clearTimeout(quiet);
      quiet = loading.size === 0 ? setTimeout(resolve, quietMilliseconds) : undefined;
    };
    const late = setTimeout(() => {
      const files = [...loading].map((request) => request.url()).join(" ");
      reject(
        new Error(
          `The page was still loading after ${patienceMilliseconds / secondMilliseconds} seconds: ${files || "one file after another"}. If that is meant to be, let the page say when it is ready, and name the place with --ready.`,
        ),
      );
    }, patienceMilliseconds);
    changed = waitForQuiet;
    waitForQuiet();
    try {
      await promise;
    } finally {
      clearTimeout(quiet);
      clearTimeout(late);
    }
  };
}

/** Ready is when the page shows a sign of its own. */
export const waitForSign =
  (page: Page, sign: string): UntilReady =>
  async (patienceMilliseconds) => {
    try {
      await page
        .locator(sign)
        .first()
        .waitFor({ state: "attached", timeout: patienceMilliseconds });
    } catch {
      throw new Error(
        `The page was not ready after ${patienceMilliseconds / secondMilliseconds} seconds: there is no ${sign}.`,
      );
    }
  };

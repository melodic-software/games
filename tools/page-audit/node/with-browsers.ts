import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import {
  cleanUpWarnings,
  failWhenInterrupted,
  missingHere,
  tellAll,
} from "@melodic-software/browser-launcher/command-error.ts";
import { keepRealMouseFree } from "@melodic-software/browser-launcher/fake-pointer-lock.ts";
import type { Browser } from "playwright-core";

export interface Browsers {
  /** Null when the pages are drawn in software. */
  readonly graphicsCard: string | null;
  /**
   * Pages that are open together each need their own, because all pages of a browser share its clipboard.
   * With a graphics card, all share one.
   */
  readonly openBrowser: () => Promise<Browser>;
  readonly cleanUp: AsyncDisposableStack;
}

async function openBrowsers(
  adapter: BrowserAdapter,
  cleanUp: AsyncDisposableStack,
): Promise<Browsers> {
  const openOne = async () => keepRealMouseFree(await adapter.open(cleanUp));
  const browser = await openOne();
  const graphicsCard = await adapter.findGraphicsCard(browser);
  const unused = [browser];
  const openBrowser = async () => (graphicsCard ? browser : (unused.pop() ?? (await openOne())));
  return { graphicsCard, openBrowser, cleanUp };
}

export function refuseMissingCard(
  { name, needsGraphicsCard }: BrowserAdapter,
  graphicsCard: string | null,
): void {
  if (needsGraphicsCard && !graphicsCard) {
    throw missingHere(
      `${name} is drawing in software, so its pictures and speed would mislead. Make the graphics card available, or choose another --browser if software is good enough.`,
    );
  }
}

/** Closes every browser at the end, whatever ends it. If only that fails, the answer gets a warning. */
export async function withBrowsers<Answer extends { readonly warnings: readonly string[] }>(
  adapter: BrowserAdapter,
  act: (browsers: Browsers) => Promise<Answer>,
): Promise<Answer> {
  let answer: Answer | undefined;
  try {
    await using cleanUp = new AsyncDisposableStack();
    answer = await Promise.race([
      failWhenInterrupted(cleanUp),
      openBrowsers(adapter, cleanUp).then(act),
    ]);
  } catch (error) {
    if (!answer) {
      throw tellAll(error);
    }
    return { ...answer, warnings: [...answer.warnings, ...cleanUpWarnings(error)] };
  }
  return answer;
}

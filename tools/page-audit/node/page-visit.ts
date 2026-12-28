import { networkInterfaces } from "node:os";
import { setTimeout as pause } from "node:timers/promises";
import { stripVTControlCharacters } from "node:util";

import { blockedBySandbox, Failure } from "@melodic-software/browser-launcher/command-error.ts";
import type { Browser, ConsoleMessage, Page } from "playwright-core";

import { failWhenFrozen } from "./frame-times.ts";
import { answers } from "./page-server.ts";
import { performStep, type Step } from "./steps.ts";

export interface Visit {
  /** Width x height of the page. */
  readonly size: string;
  /** Names and values that are added to the address. */
  readonly variant: readonly (readonly [name: string, value: string])[];
}
export interface VisitOrders {
  readonly steps: readonly Step[];
  readonly waitMilliseconds: number;
  readonly patienceMilliseconds: number;
  /** Runs before the page is opened. */
  readonly prepare?: (page: Page) => Promise<unknown>;
}
export interface OpenPage {
  readonly page: Page;
  /** Tells this visit apart from the others. */
  readonly name: string;
  readonly performSteps: (savePicture: (name: string) => Promise<void>) => Promise<void>;
}
export type Look = (open: OpenPage) => Promise<void>;

export const nameOf = ({ size, variant }: Visit): string =>
  [size, ...variant.map((pair) => pair.join("="))].join(" ");

const readMessage = (error: unknown) => stripVTControlCharacters((error as Error).message).trim();

function hasNoNetwork(): boolean {
  try {
    return Object.values(networkInterfaces())
      .flat()
      .every((address) => address?.internal);
  } catch {
    return true;
  }
}

function describePageError(error: Error): string {
  const place = /https?:\S+:\d+:\d+/.exec(error.stack ?? "")?.[0];
  return place ? `${error.message} at ${place}` : error.message;
}

function describeConsoleError(message: ConsoleMessage): string {
  const { url, lineNumber } = message.location();
  if (!url) {
    return message.text();
  }
  return `${message.text()} at ${url}${lineNumber > 0 ? `:${lineNumber + 1}` : ""}`;
}

function concernsDefaultIcon(message: ConsoleMessage): boolean {
  return URL.parse(message.location().url)?.pathname === "/favicon.ico";
}

function listenForErrors(page: Page, errors: string[]): void {
  page.on("pageerror", (error) => errors.push(describePageError(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !concernsDefaultIcon(message)) {
      errors.push(describeConsoleError(message));
    }
  });
}

function addressOf(url: string, { variant }: Visit): string {
  if (variant.length === 0) {
    return url;
  }
  const address = new URL(url);
  for (const [name, value] of variant) {
    address.searchParams.set(name, value);
  }
  return address.href;
}

function withoutHash(text: string): string {
  const address = new URL(text);
  address.hash = "";
  return address.href;
}

export function withoutVariant(error: string, url: string, visit: Visit): string {
  if (visit.variant.length === 0) {
    return error;
  }
  const opened = RegExp.escape(withoutHash(addressOf(url, visit)));
  return error
    .replaceAll(new RegExp(`${opened}(?![\\w%&=+-])`, "g"), () => withoutHash(url))
    .replaceAll(nameOf(visit), visit.size);
}

const triedEveryMilliseconds = 50;
const refused = /CONNECTION_REFUSED/;
const interrupted = /interrupted by another navigation/;

// Why: Windows reaches a port that was just opened in WSL up to a second later than WSL does.
async function goOnceReached(page: Page, address: string, patience: AbortSignal): Promise<void> {
  let refusal: unknown;
  for (;;) {
    try {
      await page.goto(address);
      return;
    } catch (error) {
      const message = readMessage(error);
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

async function openAddress(
  page: Page,
  address: string,
  patienceMilliseconds: number,
): Promise<void> {
  try {
    await goOnceReached(page, address, AbortSignal.timeout(patienceMilliseconds));
  } catch (error) {
    const reason = readMessage(error).split("\n")[0] ?? "";
    if (hasNoNetwork()) {
      throw blockedBySandbox(
        `Could not open ${address}, because this shell has no network`,
        reason,
      );
    }
    throw new Error(
      `Could not open ${address}. Check the address, and that its server is running. ${reason}`,
    );
  }
}

/**
 * Opens a page in one size and lets somebody look at it. Answers with every error of the page. One that
 * ends the visit is also only an error, unless it stopped the browser.
 */
export async function visitPage(
  { browser, url, visit }: { browser: Browser; url: string; visit: Visit },
  { steps, waitMilliseconds, patienceMilliseconds, prepare }: VisitOrders,
  look: Look,
): Promise<string[]> {
  const name = nameOf(visit);
  const errors: string[] = [];
  let performing = "";
  try {
    const [width = 0, height = 0] = visit.size.split("x").map(Number);
    await using context = await browser.newContext({ viewport: { width, height } });
    context.setDefaultTimeout(patienceMilliseconds);
    const page = await context.newPage();
    await prepare?.(page);
    listenForErrors(page, errors);
    await openAddress(page, addressOf(url, visit), patienceMilliseconds);
    await page.waitForTimeout(waitMilliseconds);
    const performSteps: OpenPage["performSteps"] = async (savePicture) => {
      for (const [index, step] of steps.entries()) {
        performing = `Step ${index + 1} ${JSON.stringify(step)} failed at ${name}. `;
        await performStep(page, step, savePicture);
      }
      performing = "";
    };
    await Promise.race([
      look({ page, name, performSteps }),
      failWhenFrozen(page, patienceMilliseconds),
    ]);
  } catch (error) {
    if (error instanceof Failure) {
      throw error;
    }
    const explained = `${performing}${readMessage(error)}`;
    if (!browser.isConnected()) {
      throw new Error(explained);
    }
    errors.push(explained);
  }
  return errors;
}

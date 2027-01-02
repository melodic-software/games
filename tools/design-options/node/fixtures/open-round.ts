import type { TestContext } from "node:test";

import { onScreen } from "@melodic-software/browser-fixtures";
import type { Page } from "playwright-core";

import type { DesignRound } from "../../core/generated/design-round.ts";
import { openPracticeRound, type PracticeRound } from "./temporary-round.ts";

const screen = await onScreen(`${import.meta.dirname}/../..`);
export const { inBrowser } = screen;

/** The page of a round, once something of it is seen. An error on it is an error of the test. */
export async function openPage(t: TestContext, address: string, scale?: number): Promise<Page> {
  const page = await screen.openPage(t, { width: 1280, height: 720, page: address, scale });
  await page.locator(".round[data-view], .ending").first().waitFor();
  return page;
}

interface RoundPage {
  readonly scale?: number;
  readonly prepare?: (round: PracticeRound) => void;
}
/** A round of its own for a test, and its page as a person sees it first. The page is closed before its program. */
export async function openRoundPage(
  t: TestContext,
  content?: DesignRound,
  { scale, prepare }: RoundPage = {},
) {
  let page: Page | undefined;
  t.after(() => page?.close());
  const round = openPracticeRound(content);
  prepare?.(round);
  page = await openPage(t, await round.start(), scale);
  return { round, page };
}

/** One key after another, as they are written here with a space between them. */
export async function press(page: Page, keys: string): Promise<void> {
  for (const key of keys.split(" ")) {
    await page.keyboard.press(key);
  }
}

/** Which part of the round is seen now. */
export const viewOf = (page: Page): Promise<string | null> =>
  page.locator(".round").getAttribute("data-view");

/** A second window beside the first one. Both share what the browser keeps. */
export async function openBeside(page: Page): Promise<Page> {
  const [second] = await Promise.all([
    page.waitForEvent("popup"),
    page.evaluate(() => {
      globalThis.open(location.href);
    }),
  ]);
  await second.locator(".round[data-view]").waitFor();
  return second;
}

export interface Box {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}
/** Where everything is that is seen and found by this. */
export const boxesOf = (page: Page, place: string): Promise<Box[]> =>
  page.locator(place).evaluateAll((nodes) =>
    nodes
      .map((node) => node.getBoundingClientRect())
      .filter(({ width }) => width > 0)
      .map(({ left, top, right, bottom }) => ({ left, top, right, bottom })),
  );
export const doMeet = (one: Box, other: Box): boolean =>
  one.left < other.right &&
  other.left < one.right &&
  one.top < other.bottom &&
  other.top < one.bottom;

import { type BrowserContext, errors, type Page } from "playwright-core";

import type { Captured } from "./generated/captured.ts";

declare global {
  interface Window {
    captureFrameStarts?: number[];
  }
}

function recordFrameStarts(): void {
  const starts: number[] = [];
  const onFrame = (now: number) => {
    starts.push(now);
    requestAnimationFrame(onFrame);
  };
  requestAnimationFrame(onFrame);
  window.captureFrameStarts = starts;
}

export function recordFrames(context: BrowserContext): Promise<unknown> {
  return context.addInitScript(recordFrameStarts);
}

function explainSilence(error: unknown): never {
  throw error instanceof errors.TimeoutError
    ? new Error("The page stopped answering. Look for a loop that never ends.")
    : error;
}

/** Playwright presses keys, moves the mouse and reads values without a time limit. Asking seldom keeps frame times true. */
export async function failWhenFrozen(page: Page, patienceMilliseconds: number): Promise<never> {
  while (true) {
    await page.waitForTimeout(patienceMilliseconds);
    await page.waitForFunction(() => true).catch(explainSilence);
  }
}

export async function takeFrameTimes(page: Page): Promise<number[]> {
  const taken = await page
    .waitForFunction(() => window.captureFrameStarts?.splice(0), undefined, { polling: 50 })
    .catch(explainSilence);
  const starts = (await taken.jsonValue()) ?? [];
  return starts.slice(1).map((start, index) => start - (starts[index] ?? start));
}

export function summarizeFrames(frameTimes: readonly number[]): Captured["frameMilliseconds"] {
  if (frameTimes.length === 0) {
    return null;
  }
  const sorted = frameTimes.toSorted((a, b) => a - b);
  const at = (share: number) => Number(sorted[Math.floor((sorted.length - 1) * share)]?.toFixed(2));
  return { middle: at(0.5), slowestOnePercent: at(0.99), slowest: at(1) };
}

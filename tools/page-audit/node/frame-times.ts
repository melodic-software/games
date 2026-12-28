import { setTimeout as waitFor } from "node:timers/promises";

import { errors, type Page } from "playwright-core";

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

export function recordFrames(page: Page): Promise<unknown> {
  return page.addInitScript(recordFrameStarts);
}

const silence = () => new Error("The page stopped answering. Look for a loop that never ends.");

function explainSilence(error: unknown): never {
  throw error instanceof errors.TimeoutError ? silence() : error;
}

async function answerWithin(page: Page, milliseconds: number): Promise<void> {
  const limit = new AbortController();
  const passed = waitFor(milliseconds, undefined, limit).then(() => {
    throw silence();
  });
  try {
    await Promise.race([page.waitForFunction(() => true).catch(explainSilence), passed]);
  } finally {
    limit.abort();
  }
}

const pauseInPatience = 1 / 4;

/** Playwright presses keys, moves the mouse and reads values without a time limit. Asking seldom keeps frame times true. */
export async function failWhenFrozen(page: Page, patienceMilliseconds: number): Promise<never> {
  while (true) {
    await page.waitForTimeout(patienceMilliseconds * pauseInPatience);
    await answerWithin(page, patienceMilliseconds);
  }
}

export async function takeFrameTimes(page: Page): Promise<number[]> {
  const taken = await page
    .waitForFunction(() => window.captureFrameStarts?.splice(0), undefined, { polling: 50 })
    .catch(explainSilence);
  const starts = (await taken.jsonValue()) ?? [];
  return starts.slice(1).map((start, index) => start - (starts[index] ?? start));
}

const shareAsFast = { middle: 0.5, slowestOnePercent: 0.99, slowest: 1 };

export function summarizeFrames(frameTimes: readonly number[]): Captured["frameMilliseconds"] {
  if (frameTimes.length === 0) {
    return null;
  }
  const sorted = frameTimes.toSorted((a, b) => a - b);
  const at = (share: number) => Number(sorted[Math.ceil(sorted.length * share) - 1]?.toFixed(2));
  return {
    middle: at(shareAsFast.middle),
    slowestOnePercent: at(shareAsFast.slowestOnePercent),
    slowest: at(shareAsFast.slowest),
  };
}

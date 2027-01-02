import { mkdirSync, renameSync, rmSync } from "node:fs";
import { dirname } from "node:path";

import type { BrowserAdapter } from "@melodic-software/browser-launcher/browser-adapter.ts";
import { wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";

import { findMissedLimits } from "../core/video-limits.ts";
import type { RecordedVideo } from "../node/generated/recorded-video.ts";
import { hideParts, refuseShownParts } from "../node/hide-parts.ts";
import { measureVideo } from "../node/measure-video.ts";
import { secondMilliseconds } from "../node/page-server.ts";
import type { OpenPage } from "../node/page-visit.ts";
import { recordTab } from "../node/record-tab.ts";
import { savesPictures } from "../node/steps.ts";
import { type GivenVisits, prepareRequest, visitAll } from "../node/visit-all.ts";
import { refuseMissingCard, withBrowsers } from "../node/with-browsers.ts";

export interface Given extends GivenVisits {
  readonly file: string;
  readonly seconds: number;
  readonly size: string;
  readonly hide?: readonly string[];
  readonly minFps?: number;
  readonly maxGap?: number;
  readonly needSound: boolean;
  /** The adapter that the setting names. */
  readonly browser: BrowserAdapter;
}

const smallest = { width: 1920, height: 1080 };

function readSize(size: string): { width: number; height: number } {
  const [width = 0, height = 0] = size.split("x").map(Number);
  if (width < smallest.width || height < smallest.height) {
    throw wrongRequest(`${size} is too small. A video has at least 1920x1080.`);
  }
  return { width, height };
}

export async function run(given: Given): Promise<RecordedVideo> {
  const { file, seconds, size, hide = [], minFps, maxGap, needSound, browser, ...asked } = given;
  const limits = { ...readSize(size), seconds, minFps, maxGap, needSound };
  if (savesPictures(asked.steps?.steps ?? [])) {
    throw wrongRequest("The steps save a picture. Take it with capture, and leave it out here.");
  }
  if (!browser.openForTabCapture) {
    throw wrongRequest(`${browser.name} cannot record. Use local-chromium or windows-chrome.`);
  }
  const request = await prepareRequest(asked);
  const unfinished = `${file}.${process.pid}`;
  let video: RecordedVideo["video"] = null;

  async function record({ page, performSteps }: OpenPage): Promise<void> {
    await performSteps(async () => undefined);
    await hideParts(page, hide);
    await recordTab(page, unfinished, seconds * secondMilliseconds);
    await refuseShownParts(page, hide);
    const measured = await measureVideo(unfinished, await page.context().newPage());
    renameSync(unfinished, file);
    video = { file, ...measured };
  }

  mkdirSync(dirname(file), { recursive: true });
  try {
    return await withBrowsers(
      { ...browser, open: browser.openForTabCapture },
      async (browsers): Promise<RecordedVideo> => {
        const { graphicsCard } = browsers;
        refuseMissingCard(browser, graphicsCard);
        const errors = await visitAll([{ size, variant: [] }], {
          request,
          browsers,
          mostOpenPages: 1,
          look: record,
        });
        return {
          format: "recorded-video",
          version: 1,
          url: request.url,
          browser: browser.name,
          graphicsCard,
          video,
          missed: video ? findMissedLimits(video, limits) : [],
          errors,
          warnings: [],
        };
      },
    );
  } finally {
    rmSync(unfinished, { force: true });
  }
}

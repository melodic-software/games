import { join } from "node:path";

import type { Page } from "playwright-core";

import { recordFrames, summarizeFrames, takeFrameTimes } from "./frame-times.ts";
import type { Captured } from "./generated/captured.ts";
import type { OpenPage, Visit } from "./page-visit.ts";
import { savesPictures } from "./steps.ts";
import { type VisitRequest, visitAll } from "./visit-all.ts";
import type { Browsers } from "./with-browsers.ts";
import { writePicture } from "./write-picture.ts";

export interface CaptureRequest extends VisitRequest {
  readonly folder: string;
  /** Width x height, each once. */
  readonly sizes: readonly string[];
  readonly startedAt: number;
}
interface VisitAtSize extends Visit {
  readonly pictures: Captured["pictures"];
  readonly frameTimes: number[];
}

const shortestMeasurementMilliseconds = 2_000;

/** Reads the frames before each picture and drops them after it, because saving one makes the page stutter. */
class Measurement {
  readonly frameTimes: number[] = [];
  readonly #page: Page;

  constructor(page: Page) {
    this.#page = page;
  }

  async drop(): Promise<void> {
    await takeFrameTimes(this.#page);
  }

  async keep(): Promise<void> {
    this.frameTimes.push(...(await takeFrameTimes(this.#page)));
  }

  async keepUntilLongEnough(): Promise<void> {
    await this.keep();
    const measured = this.frameTimes.reduce((total, time) => total + time, 0);
    if (measured < shortestMeasurementMilliseconds) {
      await this.#page.waitForTimeout(shortestMeasurementMilliseconds - measured);
      await this.keep();
    }
  }
}

async function captureAtSize(
  { page, performSteps }: OpenPage,
  { size, pictures, frameTimes }: VisitAtSize,
  { folder, steps, startedAt }: CaptureRequest,
): Promise<void> {
  const measurement = new Measurement(page);
  const savePicture = async (step: string | null) => {
    await measurement.keep();
    const file = join(folder, step ? `${step}-${size}.png` : `${size}.png`);
    writePicture(file, await page.screenshot(), startedAt);
    pictures.push({ file, size, step });
    await measurement.drop();
  };

  await measurement.drop();
  await performSteps(savePicture);
  await measurement.keepUntilLongEnough();
  if (!savesPictures(steps)) {
    await savePicture(null);
  }
  frameTimes.push(...measurement.frameTimes);
}

export async function capturePage(
  request: CaptureRequest,
  browsers: Browsers,
): Promise<Pick<Captured, "pictures" | "frameMilliseconds" | "errors">> {
  const visits = request.sizes.map(
    (size): VisitAtSize => ({ size, variant: [], pictures: [], frameTimes: [] }),
  );
  const errors = await visitAll(visits, {
    request: { ...request, prepare: recordFrames },
    browsers,
    mostOpenPages: browsers.graphicsCard ? 1 : visits.length,
    look: (open, visit) => captureAtSize(open, visit, request),
  });
  return {
    pictures: visits.flatMap(({ pictures }) => pictures),
    frameMilliseconds: summarizeFrames(visits.flatMap(({ frameTimes }) => frameTimes)),
    errors,
  };
}

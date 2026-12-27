import { join } from "node:path";

import { wrongRequest } from "@melodic-software/browser-launcher/command-error.ts";
import type { Page } from "playwright-core";

import { recordFrames, summarizeFrames, takeFrameTimes } from "./frame-times.ts";
import type { Captured } from "./generated/captured.ts";
import type { Variant } from "./generated/page-variants.ts";
import type { OpenPage } from "./page-visit.ts";
import { firstRepeated } from "./repeated.ts";
import { savesPictures } from "./steps.ts";
import { type NamedVisit, type VisitRequest, visitAll } from "./visit-all.ts";
import type { Browsers } from "./with-browsers.ts";
import { writePicture } from "./write-screenshot.ts";

export interface CaptureRequest extends VisitRequest {
  readonly folder: string;
  /** Width x height, each once. */
  readonly sizes: readonly string[];
  /** Left out, the page is taken as it opens. */
  readonly variants: readonly Variant[] | undefined;
  /** Each visit lasts at least this long after its steps began, so that there are frames to measure. */
  readonly measureMilliseconds: number;
  readonly startedAt: number;
}
interface CapturedVisit extends NamedVisit {
  readonly pictures: Captured["pictures"];
  readonly frameTimes: number[];
}

/** Reads the frames before each picture and drops them after it, because saving one makes the page stutter. */
class Measurement {
  readonly frameTimes: number[] = [];
  readonly #page: Page;
  readonly #shortestMilliseconds: number;

  constructor(page: Page, shortestMilliseconds: number) {
    this.#page = page;
    this.#shortestMilliseconds = shortestMilliseconds;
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
    if (measured < this.#shortestMilliseconds) {
      await this.#page.waitForTimeout(this.#shortestMilliseconds - measured);
      await this.keep();
    }
  }
}

const pictureName = (step: string | null, { size, name }: CapturedVisit): string =>
  `${[step ?? [], size, name ?? []].flat().join("-")}.png`;

async function captureVisit(
  { page, performSteps }: OpenPage,
  visit: CapturedVisit,
  { folder, steps, measureMilliseconds, startedAt }: CaptureRequest,
): Promise<void> {
  const { size, name, pictures, frameTimes } = visit;
  const measurement = new Measurement(page, measureMilliseconds);
  const savePicture = async (step: string | null) => {
    await measurement.keep();
    const file = join(folder, pictureName(step, visit));
    writePicture(file, await page.screenshot(), startedAt);
    pictures.push({ file, size, step, ...(name && { variant: name }) });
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

function visitsOf({ sizes, variants }: CaptureRequest): CapturedVisit[] {
  const asked: readonly Partial<Variant>[] = variants ?? [{}];
  return sizes.flatMap((size) =>
    asked.map(({ name, address }) => ({
      size,
      ...(name && { name }),
      variant: [...new URLSearchParams(address)],
      pictures: [],
      frameTimes: [],
    })),
  );
}

export function refuseSharedNames(request: CaptureRequest): void {
  const steps = savesPictures(request.steps)
    ? request.steps.flatMap(({ picture }) => picture ?? [])
    : [null];
  const repeated = firstRepeated(
    visitsOf(request).flatMap((visit) => steps.map((step) => pictureName(step, visit))),
  );
  if (repeated) {
    throw wrongRequest(
      `Two pictures would both be called "${repeated}". Rename a step or a variant.`,
    );
  }
}

export async function capturePage(
  request: CaptureRequest,
  browsers: Browsers,
): Promise<Pick<Captured, "pictures" | "frameMilliseconds" | "errors">> {
  const visits = visitsOf(request);
  const errors = await visitAll(visits, {
    request: { ...request, prepare: recordFrames },
    browsers,
    mostOpenPages: browsers.graphicsCard ? 1 : request.sizes.length,
    look: (open, visit) => captureVisit(open, visit, request),
  });
  return {
    pictures: visits.flatMap(({ pictures }) => pictures),
    frameMilliseconds: summarizeFrames(visits.flatMap(({ frameTimes }) => frameTimes)),
    errors,
  };
}

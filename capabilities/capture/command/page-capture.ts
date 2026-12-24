import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";

import type { Browser, ConsoleMessage, Page } from "playwright-core";

import { blockedBySandbox, Failure } from "./failures.ts";
import { failWhenFrozen, recordFrames, summarizeFrames, takeFrameTimes } from "./frame-times.ts";
import type { Captured } from "./generated/captured.ts";
import { savesOnServer, startServer } from "./page-server.ts";
import { pretendPointerLock } from "./pretend-pointer-lock.ts";
import { performStep, type Step } from "./steps.ts";

export interface CaptureRequest {
  readonly url: string;
  /** Starts the server of the page. Left out, the page is served already. */
  readonly serve: string | undefined;
  readonly folder: string;
  /** Width x height, each once. */
  readonly sizes: readonly string[];
  readonly steps: readonly Step[];
  readonly waitMilliseconds: number;
  readonly patienceMilliseconds: number;
  readonly startedAt: number;
}
interface Findings {
  readonly pictures: Captured["pictures"];
  readonly frameTimes: number[];
  readonly errors: Set<string>;
}
export interface Surroundings {
  /** Sizes taken together each need their own, because all pages of a browser share its clipboard. */
  readonly openBrowser: () => Promise<Browser>;
  readonly cleanUp: AsyncDisposableStack;
  /** Never with a graphics card. Sizes that share one slow each other down, and frame times would lie. */
  readonly sizesTogether: boolean;
}

const shortestMeasurementMilliseconds = 2_000;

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

/** Browsers ask for this file on their own, so a page without an icon is not broken. */
function concernsDefaultIcon(message: ConsoleMessage): boolean {
  return URL.parse(message.location().url)?.pathname === "/favicon.ico";
}

/** Two captures that share a folder would otherwise both report success, and one would show the other's page. */
function writePicture(file: string, image: Buffer, startedAt: number): void {
  const existing = statSync(file, { throwIfNoEntry: false });
  if (existing && existing.mtimeMs > startedAt) {
    throw new Error(
      `Another capture saved ${file} during this one. Give each capture its own --folder.`,
    );
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, image);
}

async function openPage(page: Page, url: string): Promise<void> {
  try {
    await page.goto(url);
  } catch (error) {
    const reason = readMessage(error).split("\n")[0] ?? "";
    if (hasNoNetwork()) {
      throw blockedBySandbox(`Could not open ${url}, because this shell has no network`, reason);
    }
    throw new Error(
      `Could not open ${url}. Check the address, and that its server is running. ${reason}`,
    );
  }
}

function listenForErrors(page: Page, errors: Set<string>): void {
  page.on("pageerror", (error) => errors.add(describePageError(error)));
  page.on("console", (message) => {
    if (message.type() === "error" && !concernsDefaultIcon(message)) {
      errors.add(describeConsoleError(message));
    }
  });
}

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
  browser: Browser,
  size: string,
  { request, findings }: { request: CaptureRequest; findings: Findings },
): Promise<void> {
  const { url, folder, waitMilliseconds, patienceMilliseconds, steps, startedAt } = request;
  const [width = 0, height = 0] = size.split("x").map(Number);
  await using context = await browser.newContext({ viewport: { width, height } });
  context.setDefaultTimeout(patienceMilliseconds);
  await context.addInitScript(pretendPointerLock);
  await recordFrames(context);
  const page = await context.newPage();
  listenForErrors(page, findings.errors);

  const measurement = new Measurement(page);
  const savePicture = async (step: string | null) => {
    await measurement.keep();
    const file = join(folder, step ? `${step}-${size}.png` : `${size}.png`);
    writePicture(file, await page.screenshot(), startedAt);
    findings.pictures.push({ file, size, step });
    await measurement.drop();
  };

  await openPage(page, url);
  await page.waitForTimeout(waitMilliseconds);
  const frozen = failWhenFrozen(page, patienceMilliseconds);
  const unlessFrozen = <Result>(work: Promise<Result>) => Promise.race([work, frozen]);
  await unlessFrozen(measurement.drop());
  for (const [index, step] of steps.entries()) {
    await unlessFrozen(performStep(page, step, savePicture)).catch((error) => {
      throw new Error(
        `Step ${index + 1} ${JSON.stringify(step)} failed at ${size}. ${readMessage(error)}`,
      );
    });
  }
  await unlessFrozen(measurement.keepUntilLongEnough());
  if (!steps.some(({ picture }) => picture)) {
    await unlessFrozen(savePicture(null));
  }
  findings.frameTimes.push(...measurement.frameTimes);
}

async function captureSize(
  size: string,
  request: CaptureRequest,
  openBrowser: () => Promise<Browser>,
): Promise<Findings> {
  const browser = await openBrowser();
  const findings: Findings = { pictures: [], frameTimes: [], errors: new Set() };
  try {
    await captureAtSize(browser, size, { request, findings });
  } catch (error) {
    if (error instanceof Failure || !browser.isConnected()) {
      throw error;
    }
    findings.errors.add(readMessage(error));
  }
  return findings;
}

const answerInOrder = <Item, Result>(
  items: readonly Item[],
  { together, act }: { together: boolean; act: (item: Item) => Promise<Result> },
): Promise<Result[]> =>
  together ? Promise.all(items.map(act)) : Array.fromAsync(items, (item) => act(item));

async function captureFromOneServer(
  request: CaptureRequest,
  { openBrowser, cleanUp, sizesTogether }: Surroundings,
): Promise<Findings[]> {
  const captureFrom = (url: string) =>
    answerInOrder(request.sizes, {
      together: sizesTogether,
      act: (size) => captureSize(size, { ...request, url }, openBrowser),
    });
  const { serve } = request;
  if (serve === undefined) {
    return captureFrom(request.url);
  }
  await using server = await startServer({ ...request, serve }, cleanUp);
  const findings = (await server.waitUntilReady()) ? await captureFrom(server.url) : [];
  const problem = server.describeProblem();
  const fromServer = { pictures: [], frameTimes: [], errors: new Set(problem ? [problem] : []) };
  return [fromServer, ...findings].map((found) => ({
    ...found,
    errors: new Set([...found.errors].map(server.withoutPort)),
  }));
}

export async function capturePage(
  request: CaptureRequest,
  surroundings: Surroundings,
): Promise<Pick<Captured, "pictures" | "frameMilliseconds" | "errors">> {
  const requests = savesOnServer(request.serve)
    ? request.sizes.map((size) => ({ ...request, sizes: [size] }))
    : [request];
  const answers = await answerInOrder(requests, {
    together: surroundings.sizesTogether,
    act: (each) => captureFromOneServer(each, surroundings),
  });
  const findings = answers.flat();
  return {
    pictures: findings.flatMap(({ pictures }) => pictures),
    frameMilliseconds: summarizeFrames(findings.flatMap(({ frameTimes }) => frameTimes)),
    errors: [...new Set(findings.flatMap(({ errors }) => [...errors]))],
  };
}

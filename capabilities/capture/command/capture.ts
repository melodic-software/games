import type { BrowserAdapter } from "./browser-adapter.ts";
import { cleanUpWarnings, failWhenInterrupted, missingHere, tellAll } from "./failures.ts";
import type { Captured } from "./generated/captured.ts";
import type { PageSteps } from "./generated/page-steps.ts";
import { findGraphicsCard } from "./graphics-card.ts";
import { type CaptureRequest, capturePage } from "./page-capture.ts";
import { refuseWithoutPort, waitForAnswer } from "./page-server.ts";
import { refuseRepeatedNames } from "./steps.ts";

export interface Given {
  readonly url: string;
  readonly serve?: string;
  readonly folder: string;
  readonly steps?: PageSteps;
  readonly size: string;
  readonly wait: number;
  readonly patience: number;
  /** The file in ./browsers/ that the setting names. */
  readonly browser: BrowserAdapter;
}

const secondMilliseconds = 1000;
const softwareWarning =
  "Drawn in software, so 3D looks and frame times here say nothing about a real graphics card.";

async function captureWith(
  adapter: BrowserAdapter,
  request: CaptureRequest,
  cleanUp: AsyncDisposableStack,
): Promise<Captured> {
  const browser = await adapter.open(cleanUp);
  const graphicsCard = await findGraphicsCard(browser);
  if (adapter.needsGraphicsCard && !graphicsCard) {
    throw missingHere(
      `${adapter.name} is drawing in software, so its pictures and speed would mislead. Make the graphics card available, or choose another --browser if software is good enough.`,
    );
  }
  const unused = [browser];
  const openBrowser = async () =>
    graphicsCard ? browser : (unused.pop() ?? (await adapter.open(cleanUp)));
  return {
    format: "captured",
    version: 1,
    url: request.url,
    browser: adapter.name,
    graphicsCard,
    ...(await capturePage(request, { openBrowser, cleanUp, sizesTogether: !graphicsCard })),
    warnings: graphicsCard ? [] : [softwareWarning],
  };
}

export async function run(given: Given): Promise<Captured> {
  const { url, serve, folder, steps, size, wait, patience, browser } = given;
  const request: CaptureRequest = {
    url,
    serve,
    folder,
    sizes: [...new Set(size.split(","))],
    steps: steps?.steps ?? [],
    waitMilliseconds: wait,
    patienceMilliseconds: patience * secondMilliseconds,
    startedAt: Date.now(),
  };
  refuseRepeatedNames(request.steps);
  refuseWithoutPort(url, serve);
  if (serve === undefined) {
    await waitForAnswer(url, AbortSignal.timeout(request.patienceMilliseconds));
  }
  let captured: Captured | undefined;
  try {
    await using cleanUp = new AsyncDisposableStack();
    captured = await Promise.race([
      failWhenInterrupted(cleanUp),
      captureWith(browser, request, cleanUp),
    ]);
  } catch (error) {
    if (!captured) {
      throw tellAll(error);
    }
    return { ...captured, warnings: [...captured.warnings, ...cleanUpWarnings(error)] };
  }
  return captured;
}

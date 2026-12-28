import { constants } from "node:http2";
import path from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { type BrowserAdapter, browserNamed } from "@melodic-software/browser-launcher";
import { name as localChromium } from "@melodic-software/browser-launcher/browsers/local-chromium.ts";
import { failWhenInterrupted, tellAll } from "@melodic-software/browser-launcher/command-error.ts";

import { millisecondsPerSecond } from "./run.ts";

type Browser = Awaited<ReturnType<BrowserAdapter["open"]>>;
type Page = Awaited<ReturnType<Browser["newPage"]>>;

const { HTTP_STATUS_BAD_REQUEST: firstErrorStatus } = constants;
const DESKTOP_VIEWPORT = { width: 1280, height: 720 };
const MOBILE_VIEWPORT = { width: 390, height: 844 };
const EXPECTED_CANVAS_WIDTH = 800;
const EXPECTED_CANVAS_HEIGHT = 600;
const MIN_DISTINCT_CANVAS_COLORS = 2;
const BROWSER_CHECK_LIMIT_MS = 60_000;
const SETTLE_AFTER_LOAD_MS = 250;
const STEERING_KEY = "ArrowRight";
const STEERING_MS = 300;
const SETTLE_AFTER_STEERING_MS = 100;

export interface CheckSummary {
  readonly name: string;
  readonly ok: boolean;
  readonly detail: string;
}

interface CanvasMetrics {
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly distinctColors: number;
  readonly outputText: string;
  readonly docOverflow: number;
  readonly frameSignature: string;
  readonly pointerLockGuarded: boolean;
}

async function withinLimit<Result>(work: Promise<Result>, milliseconds: number): Promise<Result> {
  const { promise: late, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    reject(
      new Error(
        `The browser check was not done after ${milliseconds / millisecondsPerSecond} seconds.`,
      ),
    );
  }, milliseconds);
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

async function measureStarterCanvas(page: Page, viewportWidth: number): Promise<CanvasMetrics> {
  return page.evaluate<CanvasMetrics>(`(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const canvas = document.querySelector("canvas");
    const output = document.querySelector("output");
    const docOverflow = Math.max(
      0,
      document.documentElement.scrollWidth - ${viewportWidth},
      document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    const pointerLockGuarded =
      typeof Element !== "undefined" &&
      String(Element.prototype.requestPointerLock).includes("Promise.resolve");
    if (!(canvas instanceof HTMLCanvasElement)) {
      return {
        canvasWidth: 0,
        canvasHeight: 0,
        distinctColors: 0,
        outputText: "",
        docOverflow,
        frameSignature: "",
        pointerLockGuarded,
      };
    }
    const ctx = canvas.getContext("2d");
    const colors = new Set();
    let checksum = 0;
    if (ctx) {
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 64) {
        const key = (data[i] << 16) | (data[i + 1] << 8) | data[i + 2];
        colors.add(key);
        checksum = (checksum * 31 + key) >>> 0;
      }
    }
    return {
      canvasWidth: canvas.width,
      canvasHeight: canvas.height,
      distinctColors: colors.size,
      outputText: (output?.textContent ?? "").trim(),
      docOverflow,
      frameSignature: String(checksum),
      pointerLockGuarded,
    };
  })()`);
}

interface PageErrors {
  readonly page: string[];
  readonly console: string[];
  readonly network: string[];
}

function collectErrors(page: Page, errors: PageErrors): void {
  page.on("pageerror", (error) => errors.page.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") {
      errors.console.push(message.text());
    }
  });
  page.on("response", (response) => {
    if (response.status() >= firstErrorStatus) {
      errors.network.push(`${response.status()} ${response.url()}`);
    }
  });
  page.on("requestfailed", (request) => {
    errors.network.push(request.failure()?.errorText ?? "loading failed");
  });
}

async function openStarter(
  browser: Browser,
  baseUrl: string,
  { errors, ...look }: Parameters<Browser["newContext"]>[0] & { readonly errors: PageErrors },
): Promise<Page> {
  const context = await browser.newContext(look);
  const page = await context.newPage();
  collectErrors(page, errors);
  await page.goto(`${baseUrl}/`);
  await pause(SETTLE_AFTER_LOAD_MS);
  return page;
}

interface Wanted {
  readonly baseUrl: string;
  readonly evidenceDir: string;
  readonly open?: BrowserAdapter["open"];
  readonly limitMilliseconds?: number;
}

async function lookAtStarter(
  browser: Browser,
  { baseUrl, evidenceDir }: Wanted,
): Promise<CheckSummary[]> {
  const errors: PageErrors = { page: [], console: [], network: [] };
  const desktopPage = await openStarter(browser, baseUrl, { errors, viewport: DESKTOP_VIEWPORT });
  const beforeSteer = await measureStarterCanvas(desktopPage, DESKTOP_VIEWPORT.width);
  await desktopPage.screenshot({ path: path.join(evidenceDir, "starter-desktop-1280.png") });
  await desktopPage.keyboard.down(STEERING_KEY);
  await pause(STEERING_MS);
  await desktopPage.keyboard.up(STEERING_KEY);
  await pause(SETTLE_AFTER_STEERING_MS);
  const afterSteer = await measureStarterCanvas(desktopPage, DESKTOP_VIEWPORT.width);

  const mobilePage = await openStarter(browser, baseUrl, {
    errors,
    viewport: MOBILE_VIEWPORT,
    isMobile: true,
  });
  const mobile = await measureStarterCanvas(mobilePage, MOBILE_VIEWPORT.width);
  await mobilePage.screenshot({ path: path.join(evidenceDir, "starter-mobile-390.png") });

  return [
    {
      name: "browser-starter-desktop-render",
      ok:
        beforeSteer.canvasWidth === EXPECTED_CANVAS_WIDTH &&
        beforeSteer.canvasHeight === EXPECTED_CANVAS_HEIGHT &&
        beforeSteer.distinctColors >= MIN_DISTINCT_CANVAS_COLORS &&
        beforeSteer.outputText !== "" &&
        beforeSteer.docOverflow === 0 &&
        beforeSteer.pointerLockGuarded,
      detail: `canvas=${beforeSteer.canvasWidth}x${beforeSteer.canvasHeight} colors=${beforeSteer.distinctColors} output=${beforeSteer.outputText} overflow=${beforeSteer.docOverflow} pointerLockGuarded=${beforeSteer.pointerLockGuarded}`,
    },
    {
      name: "browser-starter-steering-loop",
      ok: afterSteer.frameSignature !== beforeSteer.frameSignature,
      detail: `before=${beforeSteer.frameSignature} after=${afterSteer.frameSignature}`,
    },
    {
      name: "browser-starter-mobile-layout",
      ok: mobile.docOverflow === 0 && mobile.distinctColors >= MIN_DISTINCT_CANVAS_COLORS,
      detail: `colors=${mobile.distinctColors} overflow=${mobile.docOverflow}`,
    },
    {
      name: "browser-runtime-clean",
      ok: errors.page.length === 0 && errors.console.length === 0 && errors.network.length === 0,
      detail: `pageErrors=${errors.page.length} consoleErrors=${errors.console.length} networkErrors=${errors.network.length}`,
    },
  ];
}

/** Opens the starter in a real browser, steers it, and looks at it in the size of a phone too. */
export async function checkStarterPage(wanted: Wanted): Promise<CheckSummary[]> {
  try {
    await using cleanUp = new AsyncDisposableStack();
    const open = wanted.open ?? (await browserNamed(localChromium)).open;
    return await withinLimit(
      Promise.race([
        failWhenInterrupted(cleanUp),
        open(cleanUp).then((browser) => lookAtStarter(browser, wanted)),
      ]),
      wanted.limitMilliseconds ?? BROWSER_CHECK_LIMIT_MS,
    );
  } catch (error) {
    throw tellAll(error);
  }
}

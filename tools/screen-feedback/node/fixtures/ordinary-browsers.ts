import { existsSync, readFileSync } from "node:fs";
import { after } from "node:test";

import { browserNamed, findNewestChromium } from "@melodic-software/browser-launcher";
import { launchSwept } from "@melodic-software/browser-launcher/temporary-folder.ts";
import { type Browser, type BrowserContext, firefox, webkit } from "playwright-core";

import { noteRoots } from "./person.ts";

const allBrowsers = new AsyncDisposableStack();
after(() => allBrowsers.disposeAsync());

const start = {
  chromium: async () => (await browserNamed("local-chromium")).open(allBrowsers),
  firefox: () => launchSwept(firefox, {}, allBrowsers),
  webkit: () => launchSwept(webkit, {}, allBrowsers),
};
export type Kind = keyof typeof start;
const isInstalled: Readonly<Record<Kind, boolean>> = {
  chromium: findNewestChromium() !== undefined,
  firefox: existsSync(firefox.executablePath()),
  webkit: existsSync(webkit.executablePath()),
};
export const kinds = Object.keys(start) as Kind[];
export const whyNot = (kind: Kind): string | false => {
  const { CI, NEEDS_ALL_BROWSERS } = process.env;
  if (NEEDS_ALL_BROWSERS !== undefined) {
    return false;
  }
  if (CI !== undefined) {
    return "The job Check Browsers runs it.";
  }
  return isInstalled[kind] ? false : `Run: npx playwright-core install ${kind}`;
};

const started = new Map<Kind, Promise<Browser>>();
export async function newProfile(
  kind: Kind,
  cleanUp: AsyncDisposableStack,
): Promise<BrowserContext> {
  const starting = started.get(kind) ?? start[kind]();
  started.set(kind, starting);
  const browser = await starting;
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  cleanUp.defer(() => context.close());
  if (kind !== "chromium") {
    await noteRoots(context);
  }
  context.on("page", (page) => {
    const begun = performance.now();
    const seen: string[] = [];
    const note = (words: string): unknown =>
      seen.push(`${Math.round(performance.now() - begun)} ${words.slice(0, 160)}`);
    page.on("request", (request) => note(`asks ${request.url()}`));
    page.on("response", (response) => note(`hears ${response.status()} ${response.url()}`));
    page.on("requestfinished", (request) => note(`has ${request.url()}`));
    page.on("requestfailed", (request) =>
      note(`lost ${request.url()} ${request.failure()?.errorText}`),
    );
    page.on("domcontentloaded", () => note("parsed"));
    page.on("load", () => note("loaded"));
    page.on("crash", () => note("crashed"));
    page.on("websocket", (socket) => note(`socket ${socket.url()}`));
    page.on("console", (message) => note(`says ${message.text()}`));
    page.on("pageerror", (error) => note(`throws ${error.message}`));
    const { goto } = page;
    page.goto = async (...given) => {
      try {
        return await goto.apply(page, given);
      } catch (error) {
        process.stderr.write(`SEEN goto ${String(given[0])}: ${seen.join(" | ")}\n`);
        const byServer = Reflect.get(globalThis, "seenByServer") as string[] | undefined;
        const direct = await fetch(String(given[0]), { signal: AbortSignal.timeout(3000) }).then(
          ({ status }) => String(status),
          String,
        );
        process.stderr.write(
          `SEEN server: ${byServer?.slice(0, 20).join(" | ")} ... ${byServer?.slice(-20).join(" | ")}\n`,
        );
        process.stderr.write(`SEEN direct: ${direct}\n`);
        const sockets = readFileSync("/proc/net/tcp", "utf8");
        const port = Number(new URL(String(given[0])).port)
          .toString(16)
          .toUpperCase();
        const own = sockets.split("\n").filter((line) => line.includes(`:${port} `));
        process.stderr.write(
          `SEEN sockets: ${own.join(" ; ").replace(/\s+/g, " ").slice(0, 1200)}\n`,
        );
        throw error;
      }
    };
  });
  return context;
}

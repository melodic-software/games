import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";

import { browserNamed } from "@melodic-software/browser-launcher";
import type { Browser, Locator, Page } from "playwright-core";

import { servePages } from "./pages.ts";

const command = join(import.meta.dirname, "..", "..", "commands", "screen-feedback.ts");

export interface Told {
  readonly exitCode: number | null;
  // biome-ignore lint/suspicious/noExplicitAny: a test reads what a command printed, whatever it is
  readonly answer: any;
}
export interface Loop {
  readonly site: string;
  readonly folder: string;
  readonly browser: Browser;
  readonly state: string;
  /** Runs the command as an agent would, in a program of its own. */
  run(words: readonly string[], given?: { input?: string; from?: string }): Promise<Told>;
  /** Opens a page in the window of the person, and gives back the tab. */
  open(path: string): Promise<Page>;
}

/** An agent with a folder, and a person with a browser. Both use what they would use in earnest. */
export async function openLoop(cleanUp: AsyncDisposableStack): Promise<Loop> {
  const site = await servePages(cleanUp);
  const folder = mkdtempSync(join(tmpdir(), "feedback-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  const state = join(folder, "state");
  const browser = await (await browserNamed("local-chromium")).open(cleanUp);
  const { endpoint } = await browser.bind("person");
  cleanUp.defer(async () => void (await run(["close"])));

  async function run(
    words: readonly string[],
    { input = "", from = folder }: { input?: string; from?: string } = {},
  ): Promise<Told> {
    const { INIT_CWD: _own, ...env } = process.env;
    const child = spawn(process.execPath, [command, ...words], {
      cwd: from,
      env: { ...env, XDG_STATE_HOME: state },
      stdio: ["pipe", "pipe", "inherit"],
    });
    child.stdin.end(input);
    const said = await text(child.stdout);
    const exitCode = await new Promise<number | null>((resolve) => {
      if (child.exitCode === null) {
        child.once("exit", resolve);
      } else {
        resolve(child.exitCode);
      }
    });
    return { exitCode, answer: said.startsWith("{") ? JSON.parse(said) : said };
  }
  return {
    site,
    folder,
    state,
    browser,
    run,
    async open(path) {
      const context = browser.contexts()[0] ?? (await browser.newContext());
      const { exitCode, answer } = await run(["open", site + path, "--join", endpoint]);
      const page = context.pages().find((one) => one.url() === site + path);
      if (exitCode !== 0 || !page) {
        throw new Error(JSON.stringify(answer));
      }
      return page;
    },
  };
}

export type { Locator };

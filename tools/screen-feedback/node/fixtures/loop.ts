import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { text } from "node:stream/consumers";
import { after } from "node:test";
import { setImmediate } from "node:timers/promises";

import { browserNamed } from "@melodic-software/browser-launcher";
import { environmentWithoutScreen } from "@melodic-software/browser-launcher/without-screen.ts";
import type { Browser, BrowserContext, Page } from "playwright-core";

import type { Reply } from "../../core/generated/feedback-log.ts";
import { callProcess } from "../call-process.ts";
import { environmentForGit, findStore, makeStore, type Store } from "../find-store.ts";
import { folderStorage } from "../folder-storage.ts";
import { runProcess } from "../process.ts";
import type { Request } from "../requests.ts";
import type { Build } from "../scripts.ts";
import { buildOnce } from "./build-once.ts";
import { servePages } from "./pages.ts";

const patienceMilliseconds = 8000;
const commandMilliseconds = 15_000;
const ownFolder = join(import.meta.dirname, "..", "..");
const temporary = tmpdir();
const compiled = join(temporary, "node-compile-cache");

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
  readonly personFile: string;
  run(words: readonly string[], given?: { input?: string; from?: string }): Promise<Told>;
  ask(request: Request): Promise<Told["answer"]>;
  kill(): Promise<void>;
  signal(name: "SIGSTOP" | "SIGCONT"): void;
  open(path: string): Promise<Page>;
  openedBefore(path: string): Promise<{ readonly page: Page; readonly answer: Told["answer"] }>;
}

interface Window {
  readonly browser: Browser;
  readonly endpoint: string;
}
const allWindows = new AsyncDisposableStack();
const freeWindows: Window[] = [];
after(() => allWindows.disposeAsync());

async function borrowWindow(cleanUp: AsyncDisposableStack): Promise<Window> {
  let window = freeWindows.pop();
  if (!window) {
    const browser = await (await browserNamed("local-chromium")).open(allWindows);
    window = { browser, endpoint: (await browser.bind("person")).endpoint };
  }
  const borrowed = window;
  cleanUp.defer(async () => {
    await Promise.all(borrowed.browser.contexts().map((context) => context.close()));
    if (borrowed.browser.isConnected()) {
      freeWindows.push(borrowed);
    }
  });
  return borrowed;
}

async function startProgramHere(
  store: Store,
  build: Build,
  cleanUp: AsyncDisposableStack,
): Promise<void> {
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve, build });
  await Promise.race([started.promise, running]);
  cleanUp.defer(async () => {
    await callProcess(store, { word: "close" });
    await running;
  });
}

async function keepIn({ log: events }: Store, drafts: readonly Reply[]): Promise<void> {
  using storage = folderStorage(events);
  for (const item of drafts) {
    await storage.keep(item);
  }
}

export async function openLoop(
  cleanUp: AsyncDisposableStack,
  drafts: readonly Reply[] = [],
  build = buildOnce,
): Promise<Loop> {
  return openLoopWith(cleanUp, { tool: ownFolder, build, drafts });
}
export async function openLoopOfNewPerson(cleanUp: AsyncDisposableStack): Promise<Loop> {
  return openLoopWith(cleanUp, { tool: ownFolder, build: buildOnce, drafts: [], isNew: true });
}
export async function openWholeLoop(
  cleanUp: AsyncDisposableStack,
  tool = ownFolder,
): Promise<Loop> {
  return openLoopWith(cleanUp, { tool, drafts: [] });
}

export const largePanel = { windows: { panel: { isCollapsed: false } } };
interface LoopWanted {
  readonly tool: string;
  readonly build?: Build;
  readonly drafts: readonly Reply[];
  readonly isNew?: true;
}
async function openLoopWith(
  cleanUp: AsyncDisposableStack,
  { tool, build, drafts, isNew }: LoopWanted,
): Promise<Loop> {
  const isWhole = build === undefined;
  const command = join(tool, "commands", "screen-feedback.ts");
  const site = await servePages(cleanUp);
  const folder = mkdtempSync(join(temporary, "feedback-"));
  allWindows.defer(() => rmSync(folder, { recursive: true, force: true, maxRetries: 10 }));
  execFileSync("git", ["init", "--quiet"], { cwd: folder, env: environmentForGit() });
  const [state, config] = [join(folder, "state"), join(folder, "config")];
  const personFile = join(config, "screen-feedback", "settings.json");
  if (!isNew) {
    mkdirSync(dirname(personFile), { recursive: true });
    writeFileSync(personFile, JSON.stringify(largePanel));
  }
  const { browser, endpoint } = await borrowWindow(cleanUp);
  Object.assign(process.env, { XDG_STATE_HOME: state, XDG_CONFIG_HOME: config });
  const store = findStore(folder);
  if (build === undefined) {
    cleanUp.defer(async () => void (await run(["close"])));
  } else {
    makeStore(store, folder);
    await keepIn(store, drafts);
    await startProgramHere(store, build, cleanUp);
  }

  async function run(
    words: readonly string[],
    { input = "", from = folder }: { input?: string; from?: string } = {},
  ): Promise<Told> {
    const { INIT_CWD: _own, ...env } = environmentWithoutScreen;
    const child = spawn(process.execPath, [command, ...words], {
      cwd: from,
      env: { ...env, XDG_STATE_HOME: state, XDG_CONFIG_HOME: config, NODE_COMPILE_CACHE: compiled },
      stdio: ["pipe", "pipe", "inherit"],
      timeout: commandMilliseconds,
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
    if (child.signalCode) {
      throw new Error(`"${words.join(" ")}" was not done after ${commandMilliseconds} ms.`);
    }
    return { exitCode, answer: said.startsWith("{") ? JSON.parse(said) : said };
  }
  const pidNow = (): number =>
    Number(execFileSync("pgrep", ["-f", `process.ts ${state}`], { encoding: "utf8" }));
  async function contextNow(): Promise<BrowserContext> {
    const context = browser.contexts()[0] ?? (await browser.newContext());
    context.setDefaultTimeout(patienceMilliseconds);
    return context;
  }
  async function joinAt(path: string): Promise<Told["answer"]> {
    const { href: url } = new URL(path, site);
    if (!isWhole) {
      return ask({ word: "open", url, attach: endpoint });
    }
    const { exitCode, answer } = await run(["open", url, "--attach", endpoint]);
    if (exitCode !== 0) {
      throw new Error(JSON.stringify(answer));
    }
    return answer;
  }
  async function ask(request: Request): Promise<Told["answer"]> {
    const told = await callProcess(store, request);
    if (typeof told === "string" || told.exitCode !== 0) {
      throw new Error(JSON.stringify(told));
    }
    return told.answer;
  }
  return {
    site,
    folder,
    state,
    personFile,
    browser,
    run,
    ask,
    signal: (name) => void process.kill(pidNow(), name),
    async kill() {
      const pid = pidNow();
      process.kill(pid, "SIGKILL");
      while (isAlive(pid)) {
        await setImmediate();
      }
    },
    async open(path) {
      const context = await contextNow();
      await joinAt(path);
      const { href } = new URL(path, site);
      const page = context.pages().find((one) => one.url() === href);
      if (!page) {
        throw new Error("The page is not in the window.");
      }
      return page;
    },
    async openedBefore(path) {
      const page = await (await contextNow()).newPage();
      await page.goto(site + path);
      return { page, answer: await joinAt(path) };
    },
  };
}

export function copyOfTool(cleanUp: AsyncDisposableStack): string {
  const home = mkdtempSync(join(temporary, "tool-"));
  cleanUp.defer(() => rmSync(home, { recursive: true, force: true }));
  const folder = join(home, "tools", "screen-feedback");
  cpSync(ownFolder, folder, { recursive: true });
  symlinkSync(join(ownFolder, "..", "..", "node_modules"), join(home, "node_modules"));
  return folder;
}

function isAlive(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

import { execFileSync, spawn } from "node:child_process";
import { cpSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { after } from "node:test";
import { setImmediate } from "node:timers/promises";

import { browserNamed } from "@melodic-software/browser-launcher";
import { environmentWithoutScreen } from "@melodic-software/browser-launcher/without-screen.ts";
import type { Browser, BrowserContext, Page } from "playwright-core";

import type { Reply } from "../../core/generated/feedback-log.ts";
import { callProcess } from "../call-process.ts";
import { findStore, makeStore, type Store } from "../find-store.ts";
import { folderStorage } from "../folder-storage.ts";
import { runProcess } from "../process.ts";
import type { Request } from "../requests.ts";
import { servePages } from "./pages.ts";

const patienceMilliseconds = 8000;
// Why: a test that waits for ever keeps its browser, and then nobody hears which test it was.
const commandMilliseconds = 15_000;
const ownFolder = join(import.meta.dirname, "..", "..");
// Why: while a browser starts, the folder for temporary files is one that goes away with it.
const temporary = tmpdir();
// Why: each command is a program of its own, and would compile the same files again. Node keeps them here by default.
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
  /** Where the settings of this person are. */
  readonly personFile: string;
  /** Runs the command as an agent would, in a program of its own. */
  run(words: readonly string[], given?: { input?: string; from?: string }): Promise<Told>;
  /** Asks the program itself. For a test that wants to know something, and is not about the command. */
  ask(request: Request): Promise<Told["answer"]>;
  /** Ends the program that holds the session, as a crash would. */
  kill(): Promise<void>;
  /** Stops it for a while, as a computer that sleeps does. */
  signal(name: "SIGSTOP" | "SIGCONT"): void;
  /** Opens a page in the window of the person, and gives back the tab. */
  open(path: string): Promise<Page>;
  /** Joins a page that the person has open already. */
  openedBefore(path: string): Promise<{ readonly page: Page; readonly answer: Told["answer"] }>;
}

interface Window {
  readonly browser: Browser;
  readonly endpoint: string;
}
const allWindows = new AsyncDisposableStack();
const freeWindows: Window[] = [];
after(() => allWindows.disposeAsync());

// Why: a browser takes longer to start than a test to clear, and each still begins without pages or storage.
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

// Why: the program loads for longer than most tests take, and only some tests are about its start and end.
async function startProgramHere(store: Store, cleanUp: AsyncDisposableStack): Promise<void> {
  const started = Promise.withResolvers<void>();
  const running = runProcess(store, { started: started.resolve });
  await Promise.race([started.promise, running]);
  cleanUp.defer(async () => {
    await callProcess(store, { word: "close" });
    await running;
  });
}

async function keepIn({ facts }: Store, unsent: readonly Reply[]): Promise<void> {
  using storage = folderStorage(facts);
  for (const item of unsent) {
    await storage.keep(item);
  }
}

/** An agent with a folder, and a person with a browser. The program that holds the session runs in the test. */
export async function openLoop(
  cleanUp: AsyncDisposableStack,
  unsent: readonly Reply[] = [],
): Promise<Loop> {
  return openLoopWith(cleanUp, { tool: ownFolder, isWhole: false, unsent });
}
/** The same, and the first command starts the program, as in earnest. A test can stop it, or change the tool. */
export async function openWholeLoop(
  cleanUp: AsyncDisposableStack,
  tool = ownFolder,
): Promise<Loop> {
  return openLoopWith(cleanUp, { tool, isWhole: true, unsent: [] });
}

async function openLoopWith(
  cleanUp: AsyncDisposableStack,
  {
    tool,
    isWhole,
    unsent,
  }: { readonly tool: string; readonly isWhole: boolean; readonly unsent: readonly Reply[] },
): Promise<Loop> {
  const command = join(tool, "commands", "screen-feedback.ts");
  const site = await servePages(cleanUp);
  const folder = mkdtempSync(join(temporary, "feedback-"));
  cleanUp.defer(() => rmSync(folder, { recursive: true, force: true }));
  const [state, config] = [join(folder, "state"), join(folder, "config")];
  const { browser, endpoint } = await borrowWindow(cleanUp);
  // Why: the program here reads both before it waits for anything, so tests side by side do not mix them up.
  Object.assign(process.env, { XDG_STATE_HOME: state, XDG_CONFIG_HOME: config });
  const store = findStore(folder);
  if (isWhole) {
    cleanUp.defer(async () => void (await run(["close"])));
  } else {
    makeStore(store, folder);
    await keepIn(store, unsent);
    await startProgramHere(store, cleanUp);
  }

  async function run(
    words: readonly string[],
    { input = "", from = folder }: { input?: string; from?: string } = {},
  ): Promise<Told> {
    const { INIT_CWD: _own, ...env } = environmentWithoutScreen;
    const child = spawn(process.execPath, [command, ...words], {
      cwd: from,
      env: {
        ...env,
        XDG_STATE_HOME: state,
        XDG_CONFIG_HOME: config,
        NODE_COMPILE_CACHE: compiled,
      },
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
    const address = site + path;
    if (!isWhole) {
      return ask({ word: "open", address, join: endpoint });
    }
    const { exitCode, answer } = await run(["open", address, "--join", endpoint]);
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
    personFile: join(config, "screen-feedback", "settings.json"),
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
      const page = context.pages().find((one) => one.url() === site + path);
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

/** A copy of the tool that a test may change. */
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

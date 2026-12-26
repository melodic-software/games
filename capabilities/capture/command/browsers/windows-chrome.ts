import { type ChildProcessWithoutNullStreams, execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { delimiter, dirname, join } from "node:path";
import { pipeline } from "node:stream";
import { setTimeout as pause } from "node:timers/promises";

import { type Browser, chromium } from "playwright-core";

import { blockedBySandbox, Failure, missingHere } from "../failures.ts";

export const name = "windows-chrome";
export const needsGraphicsCard = true;

const startLimitMilliseconds = 20_000;
const scripts = join(import.meta.dirname, name);

const convertPath = (direction: "-u" | "-w", file: string) =>
  execFileSync("wslpath", [direction, file], { encoding: "utf8" }).trim();

/** WSL puts the folders of Windows on PATH. */
function findProgram(file: string, whatItIs: string): string {
  const folders = (process.env["PATH"] ?? "").split(delimiter);
  const found = folders.map((folder) => join(folder, file)).find((path) => existsSync(path));
  if (!found) {
    throw missingHere(
      `${name} needs ${whatItIs}: ${file} is not on PATH. Make it available, or use --browser local-chromium if software drawing is good enough.`,
    );
  }
  return found;
}

export interface Windows {
  readonly powershell: string;
  /** Any folder of Windows. Its programs complain when they start in one of Linux. */
  readonly home: string;
  readonly temporaryFolder: string;
}

export function findWindows(): Windows {
  const commandPrompt = findProgram("cmd.exe", "WSL on a computer with Windows");
  const powershell = findProgram("pwsh.exe", "PowerShell 7 for Windows");
  const home = dirname(commandPrompt);
  try {
    const temporary = execFileSync(commandPrompt, ["/d", "/c", "echo %TEMP%"], {
      cwd: home,
      encoding: "utf8",
      stdio: "pipe",
    });
    return { powershell, home, temporaryFolder: convertPath("-u", temporary.trim()) };
  } catch (error) {
    throw blockedBySandbox("Windows programs cannot run from this shell", (error as Error).message);
  }
}

/** One run of Chrome, with a folder of its own on the Windows side. */
interface Run extends Windows {
  readonly folder: string;
}

function startScript(
  { powershell, home, folder }: Run,
  script: string,
  scriptArguments: readonly string[],
): ChildProcessWithoutNullStreams {
  const words = ["-NoProfile", "-File", convertPath("-w", join(folder, script))];
  return spawn(powershell, [...words, ...scriptArguments], { cwd: home, detached: true });
}

interface ChromeOwner {
  readonly hasEnded: () => boolean;
  readonly readComplaint: () => string;
}

function runChrome(run: Run, chrome: string, cleanUp: AsyncDisposableStack): ChromeOwner {
  const owner = startScript(run, "run-chrome.ps1", chrome ? ["-Chrome", chrome] : []);
  const ended = once(owner, "close");
  let complaint = "";
  owner.stderr.on("data", (text) => {
    complaint += text;
  });
  cleanUp.defer(async () => {
    owner.stdin.end();
    await ended;
    if (owner.exitCode !== 0) {
      throw new Failure(
        1,
        `Windows Chrome may still be running from ${run.folder}. Close it, then delete that folder. ${complaint}`,
      );
    }
  });
  return {
    hasEnded: () => owner.exitCode !== null || owner.signalCode !== null,
    readComplaint: () => complaint.trim(),
  };
}

function readDebuggerAddress(folder: string): { port: string; debuggerPath: string } | undefined {
  try {
    const [port, debuggerPath] = readFileSync(
      join(folder, "profile", "DevToolsActivePort"),
      "utf8",
    ).split("\n");
    return port && debuggerPath ? { port, debuggerPath } : undefined;
  } catch {
    return undefined;
  }
}

async function waitForDebugger(folder: string, { hasEnded, readComplaint }: ChromeOwner) {
  const deadline = Date.now() + startLimitMilliseconds;
  while (Date.now() < deadline) {
    const address = readDebuggerAddress(folder);
    if (address) {
      return address;
    }
    if (hasEnded()) {
      throw missingHere(`Windows Chrome closed before it was ready. ${readComplaint()}`);
    }
    await pause(50);
  }
  throw missingHere(
    `Windows Chrome was not ready within ${startLimitMilliseconds / 1000} seconds.`,
  );
}

/** Chrome only accepts a debugger from its own computer, and WSL counts as another one. */
async function openRelay(
  run: Run,
  chromePort: string,
  cleanUp: AsyncDisposableStack,
): Promise<number> {
  const server = createServer((socket) => {
    const relay = startScript(run, "relay.ps1", ["-Port", chromePort]);
    const endTogether = () => socket.destroy();
    pipeline(socket, relay.stdin, endTogether);
    pipeline(relay.stdout, socket, endTogether);
  });
  cleanUp.defer(() => {
    server.close();
  });
  try {
    await once(server.listen(0, "127.0.0.1"), "listening");
  } catch (error) {
    throw blockedBySandbox("This shell may not open a network port", (error as Error).message);
  }
  return (server.address() as AddressInfo).port;
}

/** Without a program, Windows is asked where Chrome is. */
export async function open(cleanUp: AsyncDisposableStack, chrome = ""): Promise<Browser> {
  const windows = findWindows();
  const folder = mkdtempSync(join(windows.temporaryFolder, `capture-${process.pid}-`));
  cleanUp.defer(() => rm(folder, { recursive: true, force: true }));
  for (const script of ["run-chrome.ps1", "relay.ps1", "jump-lists.ps1"]) {
    copyFileSync(join(scripts, script), join(folder, script));
  }
  const run = { ...windows, folder };
  const { port, debuggerPath } = await waitForDebugger(folder, runChrome(run, chrome, cleanUp));
  const relayPort = await openRelay(run, port, cleanUp);
  return chromium.connectOverCDP(`ws://127.0.0.1:${relayPort}${debuggerPath}`, {
    artifactsDir: convertPath("-w", join(folder, "artifacts")),
  });
}

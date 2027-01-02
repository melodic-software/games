import {
  type ChildProcessWithoutNullStreams,
  execFileSync,
  spawn,
  spawnSync,
} from "node:child_process";
import { once } from "node:events";
import { copyFileSync, existsSync, mkdtempSync, readFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import { type AddressInfo, createServer } from "node:net";
import { basename, delimiter, dirname, join } from "node:path";
import { pipeline } from "node:stream";
import { setTimeout as pause } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { Command } from "../../browser-adapter.ts";
import { blockedBySandbox, Failure, missingHere } from "../../command-error.ts";

const askedEveryMilliseconds = 50;
const secondMilliseconds = 1000;
const findLimitMilliseconds = 20_000;
const relayScript = "relay.ps1";
const findScript = "find-program.ps1";
const scriptsOfAll = [relayScript, findScript, "restore-shortcuts.ps1", "end-of-run.ps1"];

export const convertPath = (direction: "-u" | "-w", file: string): string =>
  process.platform === "win32"
    ? file
    : execFileSync("wslpath", [direction, file], { encoding: "utf8" }).trim();

export function addressOnWindows(address: string): string {
  const { protocol, search, hash } = new URL(address);
  if (protocol !== "file:") {
    return address;
  }
  const file = convertPath("-w", fileURLToPath(address));
  return pathToFileURL(file, { windows: true }).href + search + hash;
}

function findProgram(file: string, whatItIs: string): string {
  const folders = (process.env["PATH"] ?? "").split(delimiter);
  const found = folders.map((folder) => join(folder, file)).find((path) => existsSync(path));
  if (!found) {
    throw missingHere(
      `A browser on Windows needs ${whatItIs}: ${file} is not on PATH. Make it available to use one.`,
    );
  }
  return found;
}

export interface Windows {
  readonly powershell: string;
  /** Any folder of Windows. Its programs complain when they start in one of Linux. */
  readonly home: string;
  readonly temporaryFolder: string;
  /** Where programs of Windows keep what stays on this computer, written as Windows does. */
  readonly localFolder: string;
}

export function findWindows(): Windows {
  const commandPrompt = findProgram("cmd.exe", "WSL on a computer with Windows");
  const powershell = findProgram("pwsh.exe", "PowerShell 7 for Windows");
  const home = dirname(commandPrompt);
  try {
    const [temporary = "", localFolder = ""] = execFileSync(
      commandPrompt,
      ["/u", "/d", "/c", "echo %TEMP%&echo %LOCALAPPDATA%"],
      { cwd: home, encoding: "utf16le", stdio: "pipe" },
    ).split(/\r?\n/);
    return { powershell, home, temporaryFolder: convertPath("-u", temporary), localFolder };
  } catch (error) {
    throw blockedBySandbox("Windows programs cannot run from this shell", (error as Error).message);
  }
}

export function whyNotInstalled(brand: string, file: string): string | undefined {
  try {
    const { powershell, home } = findWindows();
    const script = readFileSync(join(import.meta.dirname, findScript), "utf8");
    const { stdout, stderr, error } = spawnSync(
      powershell,
      ["-NoProfile", "-Command", `${script}\nFind-Program '${file}' '${brand}'`],
      { cwd: home, encoding: "utf8", timeout: findLimitMilliseconds },
    );
    if (error) {
      throw error;
    }
    return stdout.trim() ? undefined : stderr.trim() || `${brand} was not found on Windows.`;
  } catch (error) {
    return (error as Error).message;
  }
}

/** One run of a browser, with a folder of its own on the Windows side. */
export interface Run extends Windows {
  readonly folder: string;
}

/** The folder begins with the files that are named here, given from the folder of this file. */
export function openRun(files: readonly string[], cleanUp: AsyncDisposableStack): Run {
  const windows = findWindows();
  const folder = mkdtempSync(join(windows.temporaryFolder, `capture-${process.pid}-`));
  cleanUp.defer(() => rm(folder, { recursive: true, force: true }));
  for (const file of [...scriptsOfAll, ...files]) {
    copyFileSync(join(import.meta.dirname, file), join(folder, basename(file)));
  }
  return { ...windows, folder };
}

interface Script {
  readonly file: string;
  readonly given: readonly string[];
}

export const commandOf = ({ powershell, home, folder }: Run, { file, given }: Script): Command => ({
  program: powershell,
  given: ["-NoProfile", "-File", convertPath("-w", join(folder, file)), ...given],
  cwd: home,
});

function startScript(run: Run, script: Script): ChildProcessWithoutNullStreams {
  const { program, given, cwd } = commandOf(run, script);
  return spawn(program, given, { cwd, detached: true, windowsHide: true });
}

/** The script on the Windows side that a browser lives and ends with. */
export interface Owner {
  readonly brand: string;
  readonly hasEnded: () => boolean;
  readonly readComplaint: () => string;
}

/** `brand` is what people call the browser. */
export function startOwner(
  run: Run,
  { brand, ...script }: Script & { readonly brand: string },
  cleanUp: AsyncDisposableStack,
): Owner {
  const owner = startScript(run, script);
  const ended = once(owner, "close");
  let complaint = "";
  owner.stderr.on("data", (text) => {
    complaint += text;
  });
  owner.stdin.on("error", () => undefined);
  cleanUp.defer(async () => {
    owner.stdin.end();
    await ended;
    if (owner.exitCode !== 0) {
      throw new Failure(
        1,
        `${brand} on Windows may still be running from ${run.folder}. Close it, then delete that folder. ${complaint}`,
      );
    }
  });
  return {
    brand,
    hasEnded: () => owner.exitCode !== null || owner.signalCode !== null,
    readComplaint: () => complaint.trim(),
  };
}

function readIfThere(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

/** Waits for a file in which the browser says where it listens. Windows tells WSL of no change, so it is read again and again. */
export async function waitForAddress<Address>(
  { brand, hasEnded, readComplaint }: Owner,
  file: string,
  { seconds, read }: { seconds: number; read: (text: string) => Address | undefined },
): Promise<Address> {
  const deadline = Date.now() + seconds * secondMilliseconds;
  while (Date.now() < deadline) {
    const address = read(readIfThere(file));
    if (address !== undefined) {
      return address;
    }
    if (hasEnded()) {
      throw missingHere(
        `${brand} on Windows closed before it was ready. ${readComplaint()}`.trim(),
      );
    }
    await pause(askedEveryMilliseconds);
  }
  throw missingHere(`${brand} on Windows was not ready within ${seconds} seconds.`);
}

/** A browser only accepts a debugger from its own computer, and WSL counts as another one. */
export async function openRelay(
  run: Run,
  { browserPort, ownPort = 0 }: { browserPort: string; ownPort?: number },
  cleanUp: AsyncDisposableStack,
): Promise<number> {
  const server = createServer((socket) => {
    const relay = startScript(run, { file: relayScript, given: ["-Port", browserPort] });
    const endTogether = () => socket.destroy();
    pipeline(socket, relay.stdin, endTogether);
    pipeline(relay.stdout, socket, endTogether);
  });
  cleanUp.defer(() => {
    server.close();
  });
  try {
    await once(server.listen(ownPort, "127.0.0.1"), "listening");
  } catch (error) {
    throw blockedBySandbox("This shell may not open a network port", (error as Error).message);
  }
  return (server.address() as AddressInfo).port;
}

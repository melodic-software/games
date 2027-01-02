import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  globSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { linesOf } from "./lines-of.ts";
import { profileDirectory } from "./session-cookies.ts";

const ASKED_EVERY_MS = 20;
const PROFILE_IN_USE = 21;
const ONLY_THIS_ACCOUNT = 0o700;

const [program = "", folder = "", ...words] = process.argv.slice(2);
const log = join(folder, "start.log");
const portFile = join(folder, "DevToolsActivePort");
let takenBy: number | undefined;

function forgetLastRun(): void {
  rmSync(portFile, { force: true });
  const inProfile = join(folder, profileDirectory);
  for (const kept of globSync("Sessions*", { cwd: inProfile })) {
    rmSync(join(inProfile, kept), { recursive: true, force: true });
  }
}

function startBrowser(): ChildProcess {
  mkdirSync(folder, { recursive: true, mode: ONLY_THIS_ACCOUNT });
  chmodSync(folder, ONLY_THIS_ACCOUNT);
  if (!isBrowserRunning()) {
    forgetLastRun();
  }
  const given = [`--user-data-dir=${folder}`, "--remote-debugging-port=0", ...words];
  const stdio = ["ignore", "ignore", openSync(log, "w")] as const;
  const started = spawn(program, given, { detached: true, stdio: [...stdio] });
  return started.once("exit", () => {
    takenBy = runningBrowser();
  });
}

function runningBrowser(): number | undefined {
  try {
    const processId = Number(readlinkSync(join(folder, "SingletonLock")).split("-").at(-1));
    process.kill(processId, 0);
    return processId;
  } catch {
    return undefined;
  }
}

function isBrowserRunning(): boolean {
  const processId = runningBrowser();
  if (processId === undefined) {
    return false;
  }
  const asked = ["-ww", "-o", "args=", "-p", String(processId)];
  const { stdout } = spawnSync("ps", asked, { encoding: "utf8" });
  return stdout?.includes(folder) ?? true;
}

async function connect(): Promise<WebSocket> {
  const [port, path] = readFileSync(portFile, "utf8").split("\n");
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  return new Promise((resolve, reject) => {
    socket.onopen = () => resolve(socket);
    socket.onerror = reject;
  });
}

function giveUp(exitCode: number | null): never {
  process.stderr.write(readFileSync(log, "utf8"));
  process.exit(exitCode === PROFILE_IN_USE ? 1 : 0);
}

async function reachBrowser(): Promise<WebSocket> {
  for (let started = startBrowser(); ; await pause(ASKED_EVERY_MS)) {
    const hasHandedOver = started.exitCode === 0;
    const withOurWindow = hasHandedOver ? takenBy : started.pid;
    if (withOurWindow !== undefined && withOurWindow === runningBrowser()) {
      const socket = await connect().catch(() => undefined);
      if (socket) {
        return socket;
      }
    } else if (hasHandedOver) {
      started = startBrowser();
    } else if (started.exitCode !== null || started.signalCode !== null) {
      giveUp(started.exitCode);
    }
  }
}

const socket = await reachBrowser();
socket.onclose = () => process.exit(1);
socket.onmessage = ({ data }) => process.stdout.write(`${data}\n`);
for await (const line of linesOf(process.stdin)) {
  socket.send(line);
}
socket.onclose = () => process.exit(0);
socket.close();

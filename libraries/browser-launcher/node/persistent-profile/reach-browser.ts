import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { linesOf } from "./lines-of.ts";

const ASKED_EVERY_MS = 20;

const [program = "", folder = "", ...words] = process.argv.slice(2);
const log = join(folder, "start.log");

function startBrowser(): ChildProcess {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const given = [`--user-data-dir=${folder}`, "--remote-debugging-port=0", ...words];
  return spawn(program, given, { detached: true, stdio: ["ignore", "ignore", openSync(log, "w")] });
}

function connect(): Promise<WebSocket> {
  const [port, path] = readFileSync(join(folder, "DevToolsActivePort"), "utf8").split("\n");
  const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
  return new Promise((resolve, reject) => {
    socket.onopen = () => resolve(socket);
    socket.onerror = reject;
  });
}

const waiting: string[] = [];
let started = startBrowser();
let pass = (line: string): void => void waiting.push(line);
let leave = (): void => {
  started.kill();
  process.exit(0);
};

async function passInput(): Promise<void> {
  for await (const line of linesOf(process.stdin)) {
    pass(line);
  }
  leave();
}

async function reachBrowser(): Promise<WebSocket> {
  for (; ; await pause(ASKED_EVERY_MS)) {
    try {
      return await connect();
    } catch {
      if (started.exitCode === 0) {
        started = startBrowser();
      } else if (started.exitCode !== null || started.signalCode !== null) {
        process.stderr.write(readFileSync(log, "utf8"));
        process.exit(0);
      }
    }
  }
}

void passInput();
const socket = await reachBrowser();
socket.onclose = () => process.exit(1);
socket.onmessage = ({ data }) => process.stdout.write(`${data}\n`);
pass = (line) => socket.send(line);
leave = () => {
  socket.onclose = () => process.exit(0);
  socket.close();
};
waiting.forEach((line) => void pass(line));

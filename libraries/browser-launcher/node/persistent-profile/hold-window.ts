import { type ChildProcess, spawn } from "node:child_process";
import { mkdirSync, openSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";

import { linesOf } from "./lines-of.ts";

const ASKED_EVERY_MS = 20;
const OPENING_LIMIT_MS = 20_000;
const CLOSING_LIMIT_MS = 3000;

const [program = "", folder = "", url = "", ...words] = process.argv.slice(2);
const log = join(folder, "start.log");

function giveUp(reason: string): never {
  process.stderr.write(reason);
  process.exit(0);
}

function startBrowser(): ChildProcess {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  const given = [`--user-data-dir=${folder}`, "--remote-debugging-port=0", ...words, url];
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

async function reachBrowser(): Promise<WebSocket> {
  for (let started = startBrowser(); ; await pause(ASKED_EVERY_MS)) {
    try {
      return await connect();
    } catch {
      if (started.exitCode === 0) {
        started = startBrowser();
      } else if (started.exitCode !== null || started.signalCode !== null) {
        giveUp(readFileSync(log, "utf8"));
      }
    }
  }
}

const tooLate = setTimeout(
  () => giveUp(`The browser did not answer within ${OPENING_LIMIT_MS / 1000} seconds.`),
  OPENING_LIMIT_MS,
);
const socket = await reachBrowser();
const own = new Set<string>();
const opened = Promise.withResolvers<void>();
socket.onclose = () => process.exit(own.size === 0 ? 1 : 0);
socket.onmessage = ({ data }) => {
  process.stdout.write(`${data}\n`);
  const window = own.size === 0 && data.includes(url) && JSON.parse(data).params?.targetInfo;
  if (window) {
    own.add(window.targetId);
    clearTimeout(tooLate);
    opened.resolve();
  }
};
process.stdout.on("error", () => undefined);

for await (const line of linesOf(process.stdin)) {
  if (line.startsWith("+")) {
    own.add(line.slice(1));
  } else {
    socket.send(line);
  }
}
await opened.promise;
setTimeout(() => process.exit(0), CLOSING_LIMIT_MS);
for (const targetId of own) {
  socket.send(JSON.stringify({ id: 0, method: "Target.closeTarget", params: { targetId } }));
}
socket.close();

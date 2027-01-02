import { spawn } from "node:child_process";

import { linesOf } from "./lines-of.ts";

const LATE_WINDOW_LIMIT_MS = 120_000;
const CLOSING_LIMIT_MS = 3000;

const [url = "", openingLimit = "", program = "", ...given] = process.argv.slice(2);
const browser = spawn(program, given, { stdio: ["pipe", "pipe", "inherit"], windowsHide: true });
const own = new Set<string>();
const opened = Promise.withResolvers<void>();

const send = (method: string, params: object): boolean =>
  browser.stdin.write(`${JSON.stringify({ id: 0, method, params })}\n`);

async function passOn(): Promise<void> {
  for await (const line of linesOf(browser.stdout)) {
    process.stdout.write(`${line}\n`);
    const window = line.includes(url) && JSON.parse(line).params?.targetInfo;
    if (window?.url === url) {
      own.add(window.targetId);
      clearTimeout(tooLate);
      clearTimeout(never);
      opened.resolve();
    }
  }
}

const tooLate = setTimeout(() => {
  process.stdout.write(`${JSON.stringify({ method: "Window.isLate" })}\n`);
}, Number(openingLimit));
const never = setTimeout(() => {
  browser.kill();
  process.exit(0);
}, LATE_WINDOW_LIMIT_MS);
process.stdout.on("error", () => undefined);
browser.stdin.on("error", () => undefined);
browser.once("close", (code) => process.exit(own.size === 0 ? (code ?? 1) : 0));
send("Target.setDiscoverTargets", { discover: true });
void passOn();

for await (const line of linesOf(process.stdin)) {
  if (line.startsWith("+")) {
    own.add(line.slice(1));
  } else {
    browser.stdin.write(`${line}\n`);
  }
}
await opened.promise;
for (const targetId of own) {
  send("Target.closeTarget", { targetId });
}
browser.stdin.end();
setTimeout(() => process.exit(0), CLOSING_LIMIT_MS);

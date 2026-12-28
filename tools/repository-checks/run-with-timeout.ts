import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";

import { detached, signalGroup } from "@melodic-software/process-group";

import { millisecondsPerSecond } from "./run.ts";

// Why: Node's own timeout stops only the first process, so its children could run for hours.
const [reasonFile = "", seconds = "", program = "", ...words] = process.argv.slice(2);
const child = spawn(program, words, { stdio: "inherit", detached });
const stopAll = (): void => signalGroup(child.pid, "SIGKILL");

setTimeout(() => {
  writeFileSync(reasonFile, "ETIMEDOUT");
  stopAll();
}, Number(seconds) * millisecondsPerSecond).unref();

for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => {
    stopAll();
    process.exit(1);
  });
}

child.on("error", (error: NodeJS.ErrnoException) => {
  writeFileSync(reasonFile, error.code ?? "");
  process.exit(1);
});
child.on("exit", (status) => {
  stopAll();
  process.exit(status ?? 1);
});

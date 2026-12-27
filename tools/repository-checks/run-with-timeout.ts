import { spawn, spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";

/**
 * Stops a program that takes too long, together with everything it started.
 * Node's own time limit stops only the first program, and a test that never ends then runs on for hours.
 */
const [reasonFile = "", seconds = "", program = "", ...words] = process.argv.slice(2);
const isWindows = process.platform === "win32";
const child = spawn(program, words, { stdio: "inherit", detached: !isWindows });

function stopAll(): void {
  if (!child.pid) {
    return;
  }
  if (isWindows) {
    spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    return;
  }
  try {
    process.kill(-child.pid, "SIGKILL");
  } catch {
    // Everything had ended already.
  }
}

setTimeout(() => {
  writeFileSync(reasonFile, "ETIMEDOUT");
  stopAll();
}, Number(seconds) * 1000).unref();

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

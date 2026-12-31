import childProcess from "node:child_process";

export const detached = process.platform !== "win32";

export function signalGroup(pid: number | undefined, signal: NodeJS.Signals): void {
  if (pid === undefined || !Number.isSafeInteger(pid) || pid <= 1) {
    return;
  }
  if (!detached) {
    if (signal === "SIGKILL") {
      childProcess.spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"], { stdio: "ignore" });
    }
    return;
  }
  try {
    process.kill(-pid, signal);
  } catch {
    return;
  }
}

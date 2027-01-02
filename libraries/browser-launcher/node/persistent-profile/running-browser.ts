import { spawnSync } from "node:child_process";
import { readlinkSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export function readLockHolder(folder: string): number | undefined {
  try {
    const processId = Number(readlinkSync(join(folder, "SingletonLock")).split("-").at(-1));
    process.kill(processId, 0);
    return processId;
  } catch {
    return undefined;
  }
}

function runsOn(folder: string, processId: number): boolean {
  const asked = ["-ww", "-o", "args=", "-p", String(processId)];
  const { stdout } = spawnSync("ps", asked, { encoding: "utf8" });
  return stdout?.includes(folder) ?? true;
}

function isHeldOnWindows(lockFile: string): boolean {
  try {
    unlinkSync(lockFile);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ENOENT";
  }
}

export function isBrowserRunning(folder: string): boolean {
  const holder = readLockHolder(folder);
  return holder === undefined ? isHeldOnWindows(join(folder, "lockfile")) : runsOn(folder, holder);
}

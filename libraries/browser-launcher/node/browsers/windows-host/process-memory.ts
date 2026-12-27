import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { findWindows } from "./launcher.ts";

/** A process that has ended counts as nothing. */
export async function readProcessMegabytes(processes: readonly number[]): Promise<number> {
  const { powershell, home } = findWindows();
  const command = `[Math]::Round((Get-Process -Id ${processes.join(",")} -ErrorAction SilentlyContinue | Measure-Object -Property PrivateMemorySize64 -Sum).Sum / 1MB)`;
  const { stdout } = await promisify(execFile)(powershell, ["-NoProfile", "-Command", command], {
    cwd: home,
  });
  return Number(stdout);
}

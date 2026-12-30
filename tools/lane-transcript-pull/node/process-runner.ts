import { spawn } from "node:child_process";

import { detached, signalGroup } from "@melodic-software/process-group";

import type { ExecOptions, ProcessResult, ProcessRunnerPort } from "../core/ports.ts";

const FORCE_KILL_AFTER_MS = 3_000;

export function execProcess(
  command: string,
  args: readonly string[],
  options: ExecOptions = {},
): Promise<ProcessResult> {
  return new Promise((finish) => {
    const stdoutBufs: Buffer[] = [];
    const stderrBufs: Buffer[] = [];
    let timedOut = false;
    let done = false;
    let softTimer: ReturnType<typeof setTimeout> | undefined;
    let hardTimer: ReturnType<typeof setTimeout> | undefined;

    const settle = (code: number | null, stderrText: string, notFound: boolean): void => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(softTimer);
      clearTimeout(hardTimer);
      const joined = Buffer.concat(stdoutBufs);
      finish({
        code,
        stdoutText: joined.toString("utf8"),
        stdoutBytes: new Uint8Array(joined.buffer, joined.byteOffset, joined.byteLength),
        stderrText,
        timedOut,
        notFound,
      });
    };

    const child = spawn(command, [...args], {
      cwd: options.cwd,
      env: options.env ?? process.env,
      shell: false,
      detached,
      stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout?.on("data", (buf: Buffer) => stdoutBufs.push(buf));
    child.stderr?.on("data", (buf: Buffer) => stderrBufs.push(buf));
    child.once("error", (err: NodeJS.ErrnoException) =>
      settle(null, err.message, err.code === "ENOENT"),
    );
    child.once("close", (code) => settle(code, Buffer.concat(stderrBufs).toString("utf8"), false));

    if (options.timeoutMs && options.timeoutMs > 0) {
      softTimer = setTimeout(() => {
        timedOut = true;
        signalGroup(child.pid, "SIGTERM");
        hardTimer = setTimeout(() => signalGroup(child.pid, "SIGKILL"), FORCE_KILL_AFTER_MS);
        hardTimer.unref?.();
      }, options.timeoutMs);
      softTimer.unref?.();
    }
  });
}

export const createProcessRunner = (): ProcessRunnerPort => ({ exec: execProcess });

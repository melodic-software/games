import { spawn } from "node:child_process";

import { detached, signalGroup } from "@melodic-software/process-group";

import type { ProcessOutcome, ProcessRunnerPort, ProcessSpec } from "../core/ports.ts";

const KILL_GRACE_MS = 3_000;

export function runProcess(spec: ProcessSpec): Promise<ProcessOutcome> {
  return new Promise((resolve) => {
    const child = spawn(spec.command, [...spec.args], {
      cwd: spec.cwd,
      env: spec.env ?? process.env,
      shell: false,
      detached,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let timedOut = false;
    let settled = false;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    let timeoutTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (exitCode: number | null, stderrText: string, missingBinary: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeoutTimer);
      clearTimeout(killTimer);
      resolve({
        exitCode,
        stdout: Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: stderrText,
        timedOut,
        missingBinary,
      });
    };

    child.stdout?.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
    child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk));

    if (spec.timeoutMs !== undefined && spec.timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        timedOut = true;
        signalGroup(child.pid, "SIGTERM");
        killTimer = setTimeout(() => signalGroup(child.pid, "SIGKILL"), KILL_GRACE_MS);
        killTimer.unref?.();
      }, spec.timeoutMs);
      timeoutTimer.unref?.();
    }

    child.on("error", (error: NodeJS.ErrnoException) =>
      finish(null, error.message, error.code === "ENOENT"),
    );
    child.on("close", (code) => finish(code, Buffer.concat(stderrChunks).toString("utf8"), false));
  });
}

export const createProcessRunner = (): ProcessRunnerPort => ({ run: runProcess });

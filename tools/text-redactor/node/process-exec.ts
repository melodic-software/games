import { spawn } from "node:child_process";

import { detached, signalGroup } from "@melodic-software/process-group";

import type { ExecOutcome, ExecSpec, ProcessRunnerPort } from "../core/ports.ts";

const FORCE_KILL_DELAY_MS = 2_500;

export function execSubprocess(spec: ExecSpec): Promise<ExecOutcome> {
  return new Promise((resolve) => {
    const stdinMode = spec.stdin === undefined ? "ignore" : "pipe";
    const proc = spawn(spec.command, [...spec.args], {
      cwd: spec.cwd,
      env: spec.env ?? process.env,
      shell: false,
      detached,
      stdio: [stdinMode, "pipe", "pipe"],
    });
    const outBufs: Buffer[] = [];
    const errBufs: Buffer[] = [];
    let timedOut = false;
    let done = false;
    let softTimer: ReturnType<typeof setTimeout> | undefined;
    let hardTimer: ReturnType<typeof setTimeout> | undefined;

    const complete = (exitCode: number | null, errText: string, missingBinary: boolean): void => {
      if (done) {
        return;
      }
      done = true;
      clearTimeout(softTimer);
      clearTimeout(hardTimer);
      resolve({
        exitCode,
        stdout: Buffer.concat(outBufs).toString("utf8"),
        stderr: errText,
        timedOut,
        missingBinary,
      });
    };

    proc.stdout?.on("data", (buf: Buffer) => outBufs.push(buf));
    proc.stderr?.on("data", (buf: Buffer) => errBufs.push(buf));
    if (spec.stdin !== undefined && proc.stdin) {
      proc.stdin.on("error", () => {});
      proc.stdin.end(spec.stdin, "utf8");
    }

    if (spec.timeoutMs !== undefined && spec.timeoutMs > 0) {
      softTimer = setTimeout(() => {
        timedOut = true;
        signalGroup(proc.pid, "SIGTERM");
        hardTimer = setTimeout(() => signalGroup(proc.pid, "SIGKILL"), FORCE_KILL_DELAY_MS);
        hardTimer.unref?.();
      }, spec.timeoutMs);
      softTimer.unref?.();
    }

    proc.on("error", (err: NodeJS.ErrnoException) =>
      complete(null, err.message, err.code === "ENOENT"),
    );
    proc.on("close", (code) => complete(code, Buffer.concat(errBufs).toString("utf8"), false));
  });
}

export const createSubprocessRunner = (): ProcessRunnerPort => ({ run: execSubprocess });

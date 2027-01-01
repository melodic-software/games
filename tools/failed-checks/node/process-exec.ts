import { spawn } from "node:child_process";

import { detached, signalGroup } from "@melodic-software/process-group";

import type { ProcessOutcome, ProcessRunnerPort, ProcessSpec } from "../core/ports.ts";

const KILL_ESCALATION_MS = 2_500;

function terminateGroup(pid: number | undefined): ReturnType<typeof setTimeout> | undefined {
  signalGroup(pid, "SIGTERM");
  const hard = setTimeout(() => signalGroup(pid, "SIGKILL"), KILL_ESCALATION_MS);
  hard.unref?.();
  return hard;
}

function runManagedChild(spec: ProcessSpec): Promise<ProcessOutcome> {
  if (spec.signal?.aborted) {
    return Promise.resolve({
      exitCode: null,
      stdout: "",
      stdoutBytes: new Uint8Array(0),
      stderr: "Aborted",
      timedOut: false,
      aborted: true,
      missingBinary: false,
    });
  }
  const spawnOpts = {
    shell: false as const,
    detached,
    stdio: ["ignore", "pipe", "pipe"] as ["ignore", "pipe", "pipe"],
    env: spec.env ?? process.env,
    ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
  };
  return new Promise((resolve) => {
    const child = spawn(spec.command, [...spec.args], spawnOpts);
    const stdoutChunks: Buffer[] = [];
    const stderrChunks: Buffer[] = [];
    let bytesRead = 0;
    let truncatedByLimit = false;
    let timedOut = false;
    let aborted = false;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;

    const onAbort = (): void => {
      aborted = true;
      killTimer = killTimer ?? terminateGroup(child.pid);
    };
    spec.signal?.addEventListener("abort", onAbort, { once: true });

    const done = (exitCode: number | null, errText: string, missingBinary: boolean): void => {
      if (settled) {
        return;
      }
      settled = true;
      spec.signal?.removeEventListener("abort", onAbort);
      clearTimeout(timer);
      clearTimeout(killTimer);
      const combined = Buffer.concat(stdoutChunks);
      resolve({
        exitCode,
        stdout: combined.toString("utf8"),
        stdoutBytes: new Uint8Array(combined.buffer, combined.byteOffset, combined.byteLength),
        stderr: truncatedByLimit ? `output exceeded maxBytes (${spec.maxBytes})` : errText,
        timedOut,
        aborted,
        missingBinary,
      });
    };

    child.stdout?.on("data", (chunk: Buffer) => {
      bytesRead += chunk.byteLength;
      if (spec.maxBytes !== undefined && bytesRead > spec.maxBytes) {
        truncatedByLimit = true;
        killTimer = killTimer ?? terminateGroup(child.pid);
        return;
      }
      stdoutChunks.push(chunk);
    });
    child.stderr?.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
    if (spec.timeoutMs !== undefined && spec.timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        killTimer = killTimer ?? terminateGroup(child.pid);
      }, spec.timeoutMs);
      timer.unref?.();
    }
    child.on("error", (err: NodeJS.ErrnoException) =>
      done(null, err.message, err.code === "ENOENT"),
    );
    child.on("close", (code) => done(code, Buffer.concat(stderrChunks).toString("utf8"), false));
  });
}

export function createNodeProcessRunner(): ProcessRunnerPort {
  return { run: runManagedChild };
}

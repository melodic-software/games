import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

import { detached, signalGroup } from "@melodic-software/process-group";

import type { ProcessExecPort, ProcessExecResult, ProcessExecSpec } from "../core/ports.ts";

const FORCE_KILL_DELAY_MS = 2_000;

function stopProcessGroup(pid: number | undefined): ReturnType<typeof setTimeout> {
  signalGroup(pid, "SIGTERM");
  const timer = setTimeout(() => signalGroup(pid, "SIGKILL"), FORCE_KILL_DELAY_MS);
  timer.unref?.();
  return timer;
}

function executeChildProcess(spec: ProcessExecSpec): Promise<ProcessExecResult> {
  if (spec.signal?.aborted) {
    return Promise.resolve({
      exitCode: null,
      stdout: "",
      stderr: "Aborted before start",
      timedOut: false,
      aborted: true,
      missingBinary: false,
      truncated: false,
    });
  }
  const hasStdin = spec.stdinPayload !== undefined;
  const stdio: ["pipe" | "ignore", "pipe", "pipe"] = [hasStdin ? "pipe" : "ignore", "pipe", "pipe"];
  return new Promise((resolve) => {
    const child = spawn(spec.command, [...spec.args], {
      shell: false,
      detached,
      stdio,
      env: spec.env ?? process.env,
      ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
    });
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    let capturedBytes = 0;
    let truncated = false;
    let timedOut = false;
    let aborted = false;
    let finished = false;
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    let escalationTimer: ReturnType<typeof setTimeout> | undefined;

    let stopTriggered = false;
    const triggerStop = (): void => {
      stopTriggered = true;
      escalationTimer = escalationTimer ?? stopProcessGroup(child.pid);
    };
    const handleAbort = (): void => {
      aborted = true;
      triggerStop();
    };
    const handleSignal = (): void => {
      aborted = true;
      triggerStop();
    };
    spec.signal?.addEventListener("abort", handleAbort, { once: true });
    process.on("SIGINT", handleSignal);
    process.on("SIGTERM", handleSignal);

    const finalize = (
      exitCode: number | null,
      errMessage: string,
      missingBinary: boolean,
    ): void => {
      if (finished) {
        return;
      }
      finished = true;
      spec.signal?.removeEventListener("abort", handleAbort);
      process.off("SIGINT", handleSignal);
      process.off("SIGTERM", handleSignal);
      clearTimeout(deadlineTimer);
      if (stopTriggered) {
        signalGroup(child.pid, "SIGKILL");
      }
      clearTimeout(escalationTimer);
      resolve({
        exitCode,
        stdout: Buffer.concat(outChunks).toString("utf8"),
        stderr: truncated ? `output exceeded maxBytes (${spec.maxBytes})` : errMessage,
        timedOut,
        aborted,
        missingBinary,
        truncated,
      });
    };

    if (hasStdin && child.stdin !== null) {
      child.stdin.on("error", () => {});
      child.stdin.end(spec.stdinPayload, "utf8");
    }
    const withinOutputLimit = (chunk: Buffer): boolean => {
      capturedBytes += chunk.byteLength;
      if (spec.maxBytes !== undefined && capturedBytes > spec.maxBytes) {
        truncated = true;
        triggerStop();
        return false;
      }
      return true;
    };
    const stdoutDecoder = new StringDecoder("utf8");
    child.stdout?.on("data", (chunk: Buffer) => {
      if (!withinOutputLimit(chunk)) {
        return;
      }
      outChunks.push(chunk);
      const decoded = stdoutDecoder.write(chunk);
      if (decoded.length > 0) {
        spec.onStdoutChunk?.(decoded);
      }
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      if (!withinOutputLimit(chunk)) {
        return;
      }
      errChunks.push(chunk);
    });
    if (spec.timeoutMs !== undefined && spec.timeoutMs > 0) {
      deadlineTimer = setTimeout(() => {
        timedOut = true;
        triggerStop();
      }, spec.timeoutMs);
      deadlineTimer.unref?.();
    }
    child.on("error", (err: NodeJS.ErrnoException) => {
      finalize(null, err.message, err.code === "ENOENT");
    });
    child.on("close", (code) => {
      const trailing = stdoutDecoder.end();
      if (trailing.length > 0) {
        spec.onStdoutChunk?.(trailing);
      }
      finalize(code, Buffer.concat(errChunks).toString("utf8"), false);
    });
  });
}

export function createNodeProcessExec(): ProcessExecPort {
  return { run: executeChildProcess };
}

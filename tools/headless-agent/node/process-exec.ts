import { type ChildProcess, spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

import { detached, signalGroup } from "@melodic-software/process-group";

import type { ProcessExecPort, ProcessExecResult, ProcessExecSpec } from "../core/ports.ts";
import { isExistingDirectory } from "./path-safety.ts";

const FORCE_KILL_DELAY_MS = 1_500;
const PIPE_DRAIN_GRACE_MS = 500;
const TERMINATION_SIGNALS: readonly NodeJS.Signals[] = ["SIGINT", "SIGTERM", "SIGHUP"];

function makeImmediateResult(stderr: string, aborted: boolean): ProcessExecResult {
  return {
    exitCode: null,
    signal: null,
    stdout: "",
    stderr,
    timedOut: false,
    aborted,
    missingBinary: false,
    truncated: false,
  };
}

function setTerminationListeners(handler: () => void, attach: boolean): void {
  for (const sig of TERMINATION_SIGNALS) {
    if (attach) {
      process.on(sig, handler);
    } else {
      process.off(sig, handler);
    }
  }
}

function spawnChildSafe(
  spec: ProcessExecSpec,
  hasStdin: boolean,
):
  | { readonly ok: true; readonly child: ChildProcess }
  | { readonly ok: false; readonly err: string } {
  const stdio: ["pipe" | "ignore", "pipe", "pipe"] = [hasStdin ? "pipe" : "ignore", "pipe", "pipe"];
  try {
    const child = spawn(spec.command, [...spec.args], {
      shell: false,
      detached,
      stdio,
      env: spec.env,
      ...(spec.cwd === undefined ? {} : { cwd: spec.cwd }),
    });
    return { ok: true, child };
  } catch (error) {
    return {
      ok: false,
      err: error instanceof Error ? error.message : String(error),
    };
  }
}

function wireChildStreams(
  child: ChildProcess,
  spec: ProcessExecSpec,
  state: {
    readonly outChunks: Buffer[];
    readonly errChunks: Buffer[];
    readonly stdoutDecoder: StringDecoder;
    readonly onTruncated: () => void;
  },
): void {
  let capturedBytes = 0;
  const withinOutputLimit = (chunk: Buffer): boolean => {
    capturedBytes += chunk.byteLength;
    if (spec.maxBytes !== undefined && capturedBytes > spec.maxBytes) {
      state.onTruncated();
      return false;
    }
    return true;
  };
  child.stdout?.on("data", (chunk: Buffer) => {
    if (!withinOutputLimit(chunk)) {
      return;
    }
    state.outChunks.push(chunk);
    const decoded = state.stdoutDecoder.write(chunk);
    if (decoded.length > 0) {
      spec.onStdoutChunk?.(decoded);
    }
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    if (!withinOutputLimit(chunk)) {
      return;
    }
    state.errChunks.push(chunk);
  });
}

function executeChildProcess(spec: ProcessExecSpec): Promise<ProcessExecResult> {
  if (spec.signal?.aborted) {
    return Promise.resolve(makeImmediateResult("Aborted before start", true));
  }
  const hasStdin = spec.stdinPayload !== undefined;
  const spawned = spawnChildSafe(spec, hasStdin);
  if (!spawned.ok) {
    return Promise.resolve(makeImmediateResult(spawned.err, false));
  }
  const { child } = spawned;

  return new Promise((resolve) => {
    const outChunks: Buffer[] = [];
    const errChunks: Buffer[] = [];
    const stdoutDecoder = new StringDecoder("utf8");
    let truncated = false;
    let timedOut = false;
    let aborted = false;
    let finished = false;
    let stopTriggered = false;
    let exitedCode: number | null = null;
    let exitedSignal: string | null = null;
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
    let escalationTimer: ReturnType<typeof setTimeout> | undefined;
    let graceTimer: ReturnType<typeof setTimeout> | undefined;

    const flushDecoder = (): void => {
      const trailing = stdoutDecoder.end();
      if (trailing.length > 0) {
        spec.onStdoutChunk?.(trailing);
      }
    };

    const finalize = (
      exitCode: number | null,
      signal: string | null,
      errMessage: string,
      missingBinary: boolean,
    ): void => {
      if (finished) {
        return;
      }
      finished = true;
      spec.signal?.removeEventListener("abort", handleAbort);
      setTerminationListeners(handleSignal, false);
      clearTimeout(deadlineTimer);
      clearTimeout(escalationTimer);
      clearTimeout(graceTimer);
      if (child.pid !== undefined) {
        signalGroup(child.pid, "SIGKILL");
      }
      resolve({
        exitCode,
        signal,
        stdout: Buffer.concat(outChunks).toString("utf8"),
        stderr: truncated ? `output exceeded maxBytes (${spec.maxBytes})` : errMessage,
        timedOut,
        aborted,
        missingBinary,
        truncated,
      });
    };

    const startPipeGrace = (): void => {
      if (graceTimer !== undefined || finished) {
        return;
      }
      // Why: keep timer referenced so orphaned pipe holders cannot hang settlement.
      graceTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        flushDecoder();
        finalize(exitedCode, exitedSignal, Buffer.concat(errChunks).toString("utf8"), false);
      }, PIPE_DRAIN_GRACE_MS);
    };

    const escalateForceKill = (): void => {
      clearTimeout(escalationTimer);
      escalationTimer = undefined;
      signalGroup(child.pid, "SIGKILL");
      startPipeGrace();
    };

    const triggerStop = (): void => {
      if (stopTriggered) {
        return;
      }
      stopTriggered = true;
      signalGroup(child.pid, "SIGTERM");
      escalationTimer = setTimeout(escalateForceKill, FORCE_KILL_DELAY_MS);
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
    setTerminationListeners(handleSignal, true);

    if (hasStdin && child.stdin !== null) {
      child.stdin.on("error", () => {});
      child.stdin.end(spec.stdinPayload, "utf8");
    }
    wireChildStreams(child, spec, {
      outChunks,
      errChunks,
      stdoutDecoder,
      onTruncated: () => {
        truncated = true;
        triggerStop();
      },
    });
    if (spec.timeoutMs !== undefined && spec.timeoutMs > 0) {
      deadlineTimer = setTimeout(() => {
        timedOut = true;
        triggerStop();
      }, spec.timeoutMs);
      deadlineTimer.unref?.();
    }
    child.on("error", (err: NodeJS.ErrnoException) => {
      const cwdMissing = spec.cwd !== undefined && !isExistingDirectory(spec.cwd);
      finalize(null, null, err.message, err.code === "ENOENT" && !cwdMissing);
    });
    child.on("exit", (code, signal) => {
      exitedCode = code;
      exitedSignal = signal ?? null;
      clearTimeout(deadlineTimer);
      deadlineTimer = undefined;
      escalateForceKill();
    });
    child.on("close", (code, signal) => {
      flushDecoder();
      finalize(code, signal ?? null, Buffer.concat(errChunks).toString("utf8"), false);
    });
  });
}

export function createNodeProcessExec(): ProcessExecPort {
  return { run: executeChildProcess };
}

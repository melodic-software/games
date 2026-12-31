import { spawn } from "node:child_process";
import { statSync } from "node:fs";
import os from "node:os";

interface ExecOptions {
  readonly timeoutMs: number;
  readonly maxBufferBytes?: number | undefined;
  readonly env?: Readonly<Record<string, string>> | undefined;
}

export interface ExecResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly truncated?: boolean | undefined;
  readonly elapsedMs?: number | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface ExecPort {
  execFile(file: string, args: readonly string[], options: ExecOptions): Promise<ExecResult>;
}

const DEFAULT_MAX_BUFFER_BYTES = 2 * 1024 * 1024;
const KILL_GRACE_MS = 500;

function resolveSafeCwd(): string {
  try {
    const home = os.homedir();
    if (home !== "" && statSync(home).isDirectory()) {
      return home;
    }
  } catch {
    return os.tmpdir();
  }
  return os.tmpdir();
}

export const nodeExecPort: ExecPort = {
  execFile(file, args, options): Promise<ExecResult> {
    const maxBytes = options.maxBufferBytes ?? DEFAULT_MAX_BUFFER_BYTES;
    return new Promise((resolve) => {
      const child = spawn(file, args, {
        shell: false,
        windowsHide: true,
        cwd: resolveSafeCwd(),
        env: { ...process.env, NoDefaultCurrentDirectoryInExePath: "1", ...(options.env ?? {}) },
        stdio: ["ignore", "pipe", "pipe"],
      });

      const startedAt = Date.now();
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      let stdoutSize = 0;
      let stderrSize = 0;
      let truncated = false;
      let timedOut = false;
      let settled = false;
      let killTimer: NodeJS.Timeout | undefined;

      const finish = (exitCode: number | null, extraError?: string): void => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        if (killTimer !== undefined) {
          clearTimeout(killTimer);
        }
        const stderrText = Buffer.concat(stderrChunks).toString("utf8");
        resolve({
          stdout: Buffer.concat(stdoutChunks).toString("utf8"),
          stderr: extraError ? `${stderrText}\n${extraError}`.trim() : stderrText,
          exitCode,
          timedOut,
          elapsedMs: Math.max(0, Date.now() - startedAt),
          timeoutMs: options.timeoutMs,
          ...(truncated ? { truncated: true } : {}),
        });
      };

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGTERM");
        killTimer = setTimeout(() => {
          child.kill("SIGKILL");
          child.stdout?.destroy();
          child.stderr?.destroy();
          finish(null);
        }, KILL_GRACE_MS);
        killTimer.unref();
      }, options.timeoutMs);
      timer.unref();

      child.stdout?.on("data", (chunk: Buffer) => {
        if (truncated) {
          return;
        }
        if (stdoutSize + chunk.length > maxBytes) {
          truncated = true;
          return;
        }
        stdoutChunks.push(chunk);
        stdoutSize += chunk.length;
      });

      child.stderr?.on("data", (chunk: Buffer) => {
        if (stderrSize + chunk.length <= maxBytes) {
          stderrChunks.push(chunk);
          stderrSize += chunk.length;
        }
      });

      child.on("error", (error) => {
        finish(null, error.message);
      });

      child.on("close", (code) => {
        finish(code);
      });
    });
  },
};

export function firstNonEmptyLine(text: string): string | undefined {
  return text
    .trim()
    .split(/\r?\n/)
    .find((line) => line.trim() !== "");
}

export function execFailed(result: ExecResult): boolean {
  return result.timedOut || (result.truncated ?? false) || result.exitCode !== 0;
}

export interface FormatExecErrorOptions {
  readonly includeStdoutFallback?: boolean | undefined;
  readonly timeoutMs?: number | undefined;
}

export function formatExecError(result: ExecResult, options: FormatExecErrorOptions = {}): string {
  if (result.timedOut) {
    const timeoutMs = result.timeoutMs ?? options.timeoutMs;
    const details: string[] = [];
    if (result.elapsedMs !== undefined) {
      details.push(`elapsedMs=${result.elapsedMs}`);
    }
    if (timeoutMs !== undefined) {
      details.push(`timeoutMs=${timeoutMs}`);
    }
    return details.length > 0
      ? `Probe timed out before target responded (${details.join(", ")}).`
      : "Probe timed out before target responded.";
  }
  if (result.truncated) {
    return "Probe output exceeded maximum buffer limit and was truncated.";
  }
  const stderrDetail = firstNonEmptyLine(result.stderr);
  if (stderrDetail !== undefined) {
    return stderrDetail;
  }
  if (options.includeStdoutFallback) {
    const stdoutDetail = firstNonEmptyLine(result.stdout);
    if (stdoutDetail !== undefined) {
      return stdoutDetail;
    }
  }
  return `Probe exited with code ${result.exitCode ?? "unknown"}.`;
}

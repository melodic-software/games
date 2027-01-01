import { execFile as nodeExecFile } from "node:child_process";

import {
  assertCooldownInactive,
  buildAuthScopeDigest,
  prepareConditionalRequest,
  settleGuardedResponse,
} from "./conditional-request.ts";
import type { CooldownLatchPort } from "./cooldown-latch.ts";
import { DiagnosticError, formatGhFailure } from "./errors.ts";
import type { EtagCachePort } from "./etag-cache.ts";
import type { ExecPort, GhRunner } from "./ports.ts";

const MAX_EXEC_BUFFER_BYTES = 16 * 1024 * 1024;
const GH_AUTH_REQUIRED_EXIT_CODE = 4;
const GH_CLIENT_ERROR = /^gh: (?:.*\()?HTTP 4\d{2}\)?(?:\r?\n|$)/;

export { formatGhFailure, type GhRunner };

export const nodeExecPort: ExecPort = {
  execFile(command, args, options) {
    return new Promise((resolve) => {
      if (options.signal?.aborted) {
        resolve({ stdout: "", stderr: "Aborted", exitCode: 130, aborted: true, timedOut: false });
        return;
      }
      nodeExecFile(
        command,
        [...args],
        {
          timeout: options.timeoutMs,
          maxBuffer: MAX_EXEC_BUFFER_BYTES,
          windowsHide: true,
          ...(options.signal === undefined ? {} : { signal: options.signal }),
        },
        (error, stdout, stderr) => {
          if (error === null) {
            resolve({ stdout, stderr, exitCode: 0, timedOut: false, aborted: false });
            return;
          }
          const aborted = Boolean(options.signal?.aborted || error.name === "AbortError");
          const code = typeof error.code === "number" ? error.code : aborted ? 130 : 1;
          resolve({
            stdout: stdout ?? "",
            stderr: stderr || error.message,
            exitCode: code,
            timedOut: !aborted && Boolean(error.killed),
            aborted,
            notStarted: error.syscall?.startsWith("spawn"),
          });
        },
      );
    });
  },
};

export function splitRepo(repository: string): { readonly owner: string; readonly name: string } {
  const slash = repository.indexOf("/");
  if (slash <= 0 || slash === repository.length - 1) {
    throw new DiagnosticError("USAGE", `Invalid repository "${repository}".`);
  }
  return { owner: repository.slice(0, slash), name: repository.slice(slash + 1) };
}

export function parseExternalJson(raw: string, label: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new DiagnosticError(
      "UPSTREAM_FAILED",
      `Malformed JSON from ${label}: response does not parse as JSON.`,
      "Check GitHub CLI output and authentication status.",
    );
  }
}

export function parseJsonObject(raw: string, label: string): Record<string, unknown> {
  const parsed = parseExternalJson(raw, label);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new DiagnosticError("UPSTREAM_FAILED", `Expected JSON object from ${label}.`);
  }
  return parsed as Record<string, unknown>;
}

export function parsePaginatedArray(
  raw: string,
  field: string,
): readonly Record<string, unknown>[] {
  const parsed = parseExternalJson(raw, `paginated ${field}`);
  const pages = Array.isArray(parsed) ? parsed : [parsed];
  const out: Record<string, unknown>[] = [];
  for (const page of pages) {
    const items =
      typeof page === "object" && page !== null ? (page as Record<string, unknown>)[field] : null;
    if (!Array.isArray(items)) {
      continue;
    }
    for (const item of items) {
      if (typeof item === "object" && item !== null) {
        out.push(item as Record<string, unknown>);
      }
    }
  }
  return out;
}

export function asString(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

export function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function isRefusedOrUnsent(result: Awaited<ReturnType<ExecPort["execFile"]>>): boolean {
  return (
    Boolean(result.notStarted) ||
    result.exitCode === GH_AUTH_REQUIRED_EXIT_CODE ||
    GH_CLIENT_ERROR.test(result.stderr)
  );
}

function describeFailedCall(
  result: Awaited<ReturnType<ExecPort["execFile"]>>,
  timeoutMs: number,
): string {
  return result.timedOut
    ? `no answer within ${timeoutMs} ms`
    : result.stderr.trim() || result.stdout.trim() || `exit code ${result.exitCode}`;
}

export interface GhRunnerOptions {
  readonly exec?: ExecPort | undefined;
  readonly ghCommand?: string | undefined;
  readonly defaultTimeoutMs?: number | undefined;
  readonly etagCache?: EtagCachePort | undefined;
  readonly cooldownLatch?: CooldownLatchPort | undefined;
  readonly authScope?: string | undefined;
  readonly now?: (() => number) | undefined;
}

export function createGhRunner(options: GhRunnerOptions = {}): GhRunner {
  const exec = options.exec ?? nodeExecPort;
  const gh = options.ghCommand ?? "gh";
  const timeoutMs = options.defaultTimeoutMs ?? 30_000;
  const { etagCache, cooldownLatch, authScope } = options;
  const now = options.now ?? Date.now;

  return {
    exec,
    gh,
    timeoutMs,
    ...(etagCache === undefined ? {} : { etagCache }),
    ...(cooldownLatch === undefined ? {} : { cooldownLatch }),
    async runGh(args, opts) {
      if (opts?.signal?.aborted) {
        throw new DiagnosticError("ABORTED", `gh ${args[0] ?? ""} cancelled by caller signal.`);
      }
      await assertCooldownInactive(cooldownLatch, now());
      const scopeDigest = buildAuthScopeDigest(gh, authScope);
      const prepared = await prepareConditionalRequest(args, etagCache, scopeDigest);
      const res = await exec.execFile(gh, prepared.execArgs, {
        timeoutMs: opts?.timeoutMs ?? timeoutMs,
        signal: opts?.signal,
      });
      if (res.aborted) {
        throw new DiagnosticError("ABORTED", `gh ${args[0] ?? ""} cancelled by caller signal.`);
      }
      const settled = await settleGuardedResponse({
        prepared,
        stdout: res.stdout,
        stderr: res.stderr,
        exitCode: res.exitCode,
        nowMs: now(),
        etagCache,
        cooldownLatch,
      });
      if (settled !== undefined) {
        return settled;
      }
      if (res.exitCode !== 0) {
        const detail = describeFailedCall(res, opts?.timeoutMs ?? timeoutMs);
        throw formatGhFailure(args, detail, isRefusedOrUnsent(res));
      }
      return res.stdout;
    },
  };
}

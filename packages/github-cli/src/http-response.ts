import { constants } from "node:http2";

import { DEFAULT_UNTIMED_COOLDOWN_MS, parseRetryAfterMs } from "./cooldown-latch.ts";
import { DiagnosticError, formatGhFailure } from "./errors.ts";
import type { GhRunner } from "./ports.ts";
import { MS_PER_SECOND } from "./time-units.ts";

export const RATE_LIMIT_HEADER = Object.freeze({
  remaining: "x-ratelimit-remaining",
  reset: "x-ratelimit-reset",
});

export interface HttpResponse {
  readonly status: number;
  readonly headers: ReadonlyMap<string, string>;
  readonly body: string;
}

export function parseIncludedResponse(stdout: string): HttpResponse | undefined {
  const statusLine = /^HTTP\/\S+ (\d{3})/.exec(stdout);
  if (statusLine === null) {
    return undefined;
  }
  const split = /\r?\n\r?\n/.exec(stdout);
  const head = split === null ? stdout : stdout.slice(0, split.index);
  const headers = new Map<string, string>();
  for (const line of head.split(/\r?\n/).slice(1)) {
    const colon = line.indexOf(":");
    if (colon > 0) {
      headers.set(line.slice(0, colon).toLowerCase(), line.slice(colon + 1).trim());
    }
  }
  return {
    status: Number(statusLine[1]),
    headers,
    body: split === null ? "" : stdout.slice(split.index + split[0].length),
  };
}

export function headerNumber(response: HttpResponse, name: string): number | undefined {
  const raw = response.headers.get(name);
  return raw !== undefined && /^\d+$/.test(raw) ? Number(raw) : undefined;
}

interface RateLimited {
  readonly kind: "limited";
  readonly resumeAtMs?: number | undefined;
}

/** A read that says nothing about the resource and may succeed later. */
export type UnavailableReading = RateLimited | { readonly kind: "failed"; readonly detail: string };

const FINAL_READ_GRACE_MS = 5_000;

export interface ReadRequest {
  readonly now: () => number;
  readonly deadlineMs: number;
  readonly signal?: AbortSignal | undefined;
}

const hasGraphqlErrors = (body: string) => /"errors"\s*:\s*\[/.test(body);
const isGraphqlNotFound = (body: string) => /"type"\s*:\s*"NOT_FOUND"/.test(body);

function readRateLimit(response: HttpResponse, nowMs: number): RateLimited | undefined {
  const isTooManyRequests = response.status === constants.HTTP_STATUS_TOO_MANY_REQUESTS;
  const isRefusedQuery =
    response.status === constants.HTTP_STATUS_OK && hasGraphqlErrors(response.body);
  if (
    !isTooManyRequests &&
    !isRefusedQuery &&
    response.status !== constants.HTTP_STATUS_FORBIDDEN
  ) {
    return undefined;
  }
  const retryAfterUntilMs = parseRetryAfterMs(response.headers.get("retry-after"), nowMs);
  if (retryAfterUntilMs !== undefined) {
    return { kind: "limited", resumeAtMs: retryAfterUntilMs };
  }
  if (headerNumber(response, RATE_LIMIT_HEADER.remaining) === 0) {
    const resetSec = headerNumber(response, RATE_LIMIT_HEADER.reset);
    return {
      kind: "limited",
      resumeAtMs: resetSec === undefined ? undefined : resetSec * MS_PER_SECOND,
    };
  }
  return isTooManyRequests || /rate limit/i.test(response.body) ? { kind: "limited" } : undefined;
}

async function recordReadLimit(
  runner: GhRunner,
  status: number,
  limited: RateLimited,
  nowMs: number,
): Promise<RateLimited> {
  if (runner.cooldownLatch === undefined) {
    return limited;
  }
  const targetUntilMs = limited.resumeAtMs ?? nowMs + DEFAULT_UNTIMED_COOLDOWN_MS;
  const recorded = await runner.cooldownLatch.recordLimit(
    targetUntilMs,
    `HTTP ${status} rate limit`,
    nowMs,
  );
  return { kind: "limited", resumeAtMs: recorded?.untilMs ?? limited.resumeAtMs };
}

/** Throws only when a retry cannot help, such as for a missing resource. */
export async function readResource(
  runner: GhRunner,
  args: readonly string[],
  request: ReadRequest,
): Promise<{ readonly kind: "response"; readonly response: HttpResponse } | UnavailableReading> {
  if (request.signal?.aborted) {
    throw new DiagnosticError("ABORTED", "Wait cancelled by caller signal.");
  }
  const active = runner.cooldownLatch
    ? await runner.cooldownLatch.readActive(request.now())
    : undefined;
  if (active !== undefined) {
    return { kind: "limited", resumeAtMs: active.untilMs };
  }
  const remainingMs = Math.max(FINAL_READ_GRACE_MS, request.deadlineMs - request.now());
  const res = await runner.exec.execFile(runner.gh, args, {
    timeoutMs: Math.min(runner.timeoutMs, remainingMs),
    signal: request.signal,
  });
  if (res.aborted) {
    throw new DiagnosticError("ABORTED", "Wait cancelled by caller signal.");
  }
  const detail = res.stderr.trim() || `exit code ${res.exitCode}`;
  const response = parseIncludedResponse(res.stdout);
  if (response === undefined || response.status >= constants.HTTP_STATUS_INTERNAL_SERVER_ERROR) {
    return { kind: "failed", detail };
  }
  if (response.status === constants.HTTP_STATUS_NOT_MODIFIED) {
    return { kind: "response", response };
  }
  const nowMs = request.now();
  const limited = readRateLimit(response, nowMs);
  if (limited !== undefined) {
    return recordReadLimit(runner, response.status, limited, nowMs);
  }
  if (response.status !== constants.HTTP_STATUS_OK || isGraphqlNotFound(response.body)) {
    throw formatGhFailure(args, detail);
  }
  return res.exitCode === 0 ? { kind: "response", response } : { kind: "failed", detail };
}

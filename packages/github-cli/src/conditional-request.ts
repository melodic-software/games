import { type CooldownLatchPort, parseRateLimitCooldown } from "./cooldown-latch.ts";
import { DiagnosticError } from "./errors.ts";
import {
  buildConditionalHeaders,
  type EtagCacheEntry,
  type EtagCachePort,
  resolveConditionalResponse,
} from "./etag-cache.ts";
import { type HttpResponse, parseIncludedResponse } from "./http-response.ts";
import { MS_PER_SECOND } from "./time-units.ts";

const STDERR_RATE_LIMIT_PATTERN = /HTTP 429|rate limit|secondary rate limit|abuse detection/i;
const STDERR_UNTIMED_COOLDOWN_MS = 60 * MS_PER_SECOND;
const NON_CACHEABLE_FLAGS = new Set([
  ...["-i", "--include", "--paginate", "--slurp", "-q", "--jq", "-t", "--template"],
  ...["-f", "--raw-field", "-F", "--field", "--input"],
]);
const NON_CACHEABLE_PREFIXES = ["--raw-field=", "--field=", "--input=", "--jq=", "--template="];

function isBlockedApiFlag(arg: string): boolean {
  return (
    arg === "graphql" ||
    NON_CACHEABLE_FLAGS.has(arg) ||
    NON_CACHEABLE_PREFIXES.some((prefix) => arg.startsWith(prefix))
  );
}

function readPairedFlagValue(
  args: readonly string[],
  index: number,
  shortFlag: string,
  longFlag: string,
): { readonly value: string; readonly step: number } | undefined {
  const arg = args[index] ?? "";
  if (arg === shortFlag || arg === longFlag) {
    return { value: args[index + 1] ?? "", step: 1 };
  }
  const prefix = `${longFlag}=`;
  return arg.startsWith(prefix) ? { value: arg.slice(prefix.length), step: 0 } : undefined;
}

function isCacheableApiGet(args: readonly string[]): boolean {
  if (args[0] !== "api") {
    return false;
  }
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (isBlockedApiFlag(arg)) {
      return false;
    }
    const method = readPairedFlagValue(args, i, "-X", "--method");
    if (method !== undefined) {
      if (method.value.toUpperCase() !== "GET") {
        return false;
      }
      i += method.step;
      continue;
    }
    const header = readPairedFlagValue(args, i, "-H", "--header");
    if (header !== undefined) {
      if (/^if-none-match\s*:/i.test(header.value)) {
        return false;
      }
      i += header.step;
    }
  }
  return true;
}

export interface PreparedRequest {
  readonly execArgs: readonly string[];
  readonly cacheKey?: string | undefined;
  readonly cached?: EtagCacheEntry | undefined;
}

export async function assertCooldownInactive(
  latch: CooldownLatchPort | undefined,
  nowMs: number,
): Promise<void> {
  const active = latch ? await latch.readActive(nowMs) : undefined;
  if (active === undefined) {
    return;
  }
  throw new DiagnosticError(
    "UPSTREAM_FAILED",
    `GitHub rate-limit cooldown active until ${new Date(active.untilMs).toISOString()} (${active.reason}).`,
    "Wait until the cooldown expires before retrying.",
    { noEffect: true },
  );
}

export async function prepareConditionalRequest(
  args: readonly string[],
  etagCache: EtagCachePort | undefined,
): Promise<PreparedRequest> {
  if (etagCache === undefined || !isCacheableApiGet(args)) {
    return { execArgs: args };
  }
  const cacheKey = args.join("\0");
  const cached = await etagCache.get(cacheKey);
  const extraHeaders = Object.entries(buildConditionalHeaders(cached)).flatMap(([k, v]) => [
    "-H",
    `${k}: ${v}`,
  ]);
  return {
    execArgs: ["api", "--include", ...args.slice(1), ...extraHeaders],
    cacheKey,
    cached,
  };
}

export async function settleGuardedResponse(context: {
  readonly prepared: PreparedRequest;
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number;
  readonly nowMs: number;
  readonly etagCache: EtagCachePort | undefined;
  readonly cooldownLatch: CooldownLatchPort | undefined;
}): Promise<string | undefined> {
  const { prepared, stdout, stderr, exitCode, nowMs, etagCache, cooldownLatch } = context;
  const shouldParse = prepared.cacheKey !== undefined || cooldownLatch !== undefined;
  const parsed: HttpResponse | undefined = shouldParse ? parseIncludedResponse(stdout) : undefined;

  if (cooldownLatch !== undefined) {
    await recordCooldown(cooldownLatch, parsed, stderr, exitCode, nowMs);
  }
  if (etagCache === undefined || prepared.cacheKey === undefined || parsed === undefined) {
    return undefined;
  }
  return applyCacheResolution(etagCache, prepared.cacheKey, parsed, {
    cached: prepared.cached,
    exitCode,
    nowMs,
  });
}

async function recordCooldown(
  latch: CooldownLatchPort,
  parsed: HttpResponse | undefined,
  stderr: string,
  exitCode: number,
  nowMs: number,
): Promise<void> {
  if (parsed !== undefined) {
    const cooldown = parseRateLimitCooldown(parsed.status, parsed.headers, parsed.body, nowMs);
    if (cooldown !== undefined) {
      await latch.recordLimit(cooldown.untilMs, cooldown.reason, nowMs);
    }
    return;
  }
  if (exitCode !== 0 && STDERR_RATE_LIMIT_PATTERN.test(stderr)) {
    await latch.recordLimit(nowMs + STDERR_UNTIMED_COOLDOWN_MS, "gh rate limit", nowMs);
  }
}

async function applyCacheResolution(
  cache: EtagCachePort,
  cacheKey: string,
  parsed: HttpResponse,
  state: {
    readonly cached: EtagCacheEntry | undefined;
    readonly exitCode: number;
    readonly nowMs: number;
  },
): Promise<string | undefined> {
  const resolved = resolveConditionalResponse(
    parsed.status,
    parsed.headers,
    parsed.body,
    state.cached,
    state.nowMs,
  );
  if (resolved.outcome === "not-modified") {
    if (state.cached !== undefined && resolved.etag !== state.cached.etag) {
      await cache.set(cacheKey, resolved.cacheEntry);
    }
    return resolved.body;
  }
  if (resolved.outcome === "ok" && state.exitCode === 0) {
    if (resolved.cacheEntry !== undefined) {
      await cache.set(cacheKey, resolved.cacheEntry);
    }
    return resolved.body;
  }
  return undefined;
}

import { createHash } from "node:crypto";

import {
  type CooldownLatchPort,
  DEFAULT_UNTIMED_COOLDOWN_MS,
  parseRateLimitCooldown,
} from "./cooldown-latch.ts";
import { DiagnosticError } from "./errors.ts";
import {
  buildConditionalHeaders,
  type EtagCacheEntry,
  type EtagCachePort,
  resolveConditionalResponse,
} from "./etag-cache.ts";
import { type HttpResponse, parseIncludedResponse } from "./http-response.ts";

const STDERR_RATE_LIMIT_PATTERN = /HTTP 429|rate limit|secondary rate limit|abuse detection/i;
const GRAPHQL_ENDPOINT_PATTERN = /^\/?graphql(?:[?#]|$)/i;
const BLOCKED_LONG_FLAGS = new Set([
  "--include",
  "--paginate",
  "--slurp",
  "--silent",
  "--cache",
  "--jq",
  "--template",
  "--raw-field",
  "--field",
  "--input",
]);
const BLOCKED_SHORT_FLAGS = new Set(["i", "q", "t", "f", "F"]);

function isBlockedFlag(arg: string): boolean {
  if (arg.startsWith("--")) {
    const eq = arg.indexOf("=");
    const name = eq === -1 ? arg : arg.slice(0, eq);
    return BLOCKED_LONG_FLAGS.has(name);
  }
  if (arg.startsWith("-") && arg.length >= 2) {
    return BLOCKED_SHORT_FLAGS.has(arg[1] ?? "");
  }
  return false;
}

function readShortOrLongFlag(
  args: readonly string[],
  index: number,
  shortFlag: string,
  longFlag: string,
): { readonly value: string; readonly step: number } | undefined {
  const arg = args[index] ?? "";
  if (arg === shortFlag || arg === longFlag) {
    return { value: args[index + 1] ?? "", step: 1 };
  }
  const longPrefix = `${longFlag}=`;
  if (arg.startsWith(longPrefix)) {
    return { value: arg.slice(longPrefix.length), step: 0 };
  }
  if (arg.startsWith(shortFlag) && arg.length > shortFlag.length) {
    const rest = arg.slice(shortFlag.length);
    return { value: rest.startsWith("=") ? rest.slice(1) : rest, step: 0 };
  }
  return undefined;
}

function scanApiArg(
  args: readonly string[],
  index: number,
): { readonly allowed: boolean; readonly step: number } {
  const arg = args[index] ?? "";
  if (isBlockedFlag(arg) || (!arg.startsWith("-") && GRAPHQL_ENDPOINT_PATTERN.test(arg))) {
    return { allowed: false, step: 0 };
  }
  const method = readShortOrLongFlag(args, index, "-X", "--method");
  if (method !== undefined) {
    return { allowed: method.value.toUpperCase() === "GET", step: method.step };
  }
  const header = readShortOrLongFlag(args, index, "-H", "--header");
  if (header !== undefined) {
    return { allowed: !/^if-none-match\s*:/i.test(header.value), step: header.step };
  }
  return { allowed: true, step: 0 };
}

function isCacheableApiGet(args: readonly string[]): boolean {
  if (args[0] !== "api") {
    return false;
  }
  let afterDoubleDash = false;
  for (let i = 1; i < args.length; i += 1) {
    const arg = args[i] ?? "";
    if (afterDoubleDash) {
      if (GRAPHQL_ENDPOINT_PATTERN.test(arg)) {
        return false;
      }
      continue;
    }
    if (arg === "--") {
      afterDoubleDash = true;
      continue;
    }
    const scanned = scanApiArg(args, i);
    if (!scanned.allowed) {
      return false;
    }
    i += scanned.step;
  }
  return true;
}

export function buildAuthScopeDigest(
  ghCommand: string,
  authScope?: string | undefined,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string {
  const scopeTuple = [
    ghCommand,
    authScope ?? "",
    env.GH_HOST ?? "",
    env.GH_CONFIG_DIR ?? "",
    env.GH_TOKEN ?? "",
    env.GITHUB_TOKEN ?? "",
    env.GH_ENTERPRISE_TOKEN ?? "",
    env.GITHUB_ENTERPRISE_TOKEN ?? "",
  ];
  return createHash("sha256").update(JSON.stringify(scopeTuple)).digest("hex");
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
  scopeDigest: string,
): Promise<PreparedRequest> {
  if (etagCache === undefined || !isCacheableApiGet(args)) {
    return { execArgs: args };
  }
  const cacheKey = [scopeDigest, ...args].join("\0");
  const cached = await etagCache.get(cacheKey);
  const extraHeaders = Object.entries(buildConditionalHeaders(cached)).flatMap(([k, v]) => [
    "-H",
    `${k}: ${v}`,
  ]);
  return {
    execArgs: ["api", "--include", ...extraHeaders, ...args.slice(1)],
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
    await latch.recordLimit(nowMs + DEFAULT_UNTIMED_COOLDOWN_MS, "gh rate limit", nowMs);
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
  if (resolved.outcome === "not-modified-miss") {
    throw new DiagnosticError(
      "UPSTREAM_FAILED",
      "GitHub returned HTTP 304 Not Modified without a cached payload.",
    );
  }
  if (state.exitCode !== 0) {
    return undefined;
  }
  if (resolved.outcome === "ok" && resolved.cacheEntry !== undefined) {
    await cache.set(cacheKey, resolved.cacheEntry);
    return resolved.body;
  }
  if (state.cached !== undefined) {
    await cache.delete(cacheKey);
  }
  return resolved.body;
}

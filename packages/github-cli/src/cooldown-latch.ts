import { mkdir, open, readFile, rm, stat } from "node:fs/promises";
import { constants } from "node:http2";
import { dirname } from "node:path";

import {
  type HeaderSource,
  parseJsonRecord,
  readHeaderValue,
  resolveDefaultCachePath,
  writeAtomicFile0600,
} from "./etag-cache.ts";
import { MS_PER_SECOND } from "./time-units.ts";

export const DEFAULT_MAX_COOLDOWN_MS = 60 * 60 * MS_PER_SECOND;
export const DEFAULT_UNTIMED_COOLDOWN_MS = 60 * MS_PER_SECOND;
const LOCK_STALE_MS = 10_000;
const MAX_LOCK_ATTEMPTS = 200;
const LOCK_RETRY_BASE_MS = 5;
const LOCK_RETRY_MAX_MS = 40;
const RATE_LIMIT_BODY_PATTERN = /rate limit|secondary rate limit|abuse detection/i;
const GRAPHQL_ERRORS_PATTERN = /"errors"\s*:\s*\[/;

export interface CooldownLatchState {
  readonly untilMs: number;
  readonly reason: string;
  readonly recordedAtMs: number;
}

export interface CooldownLatchPort {
  readActive(nowMs?: number): Promise<CooldownLatchState | undefined>;
  recordLimit(
    untilMs: number,
    reason: string,
    nowMs?: number,
  ): Promise<CooldownLatchState | undefined>;
  clear(): Promise<void>;
}

export interface FileCooldownLatchOptions {
  readonly filePath?: string | undefined;
  readonly maxCooldownMs?: number | undefined;
}

export interface ParsedRateLimitCooldown {
  readonly untilMs: number;
  readonly reason: string;
}

function parseNonNegativeInt(raw: string | undefined): number | undefined {
  const trimmed = raw?.trim();
  return trimmed !== undefined && /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
}

export function parseRetryAfterMs(raw: string | undefined, nowMs: number): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const deltaSeconds = parseNonNegativeInt(raw);
  if (deltaSeconds !== undefined) {
    return nowMs + deltaSeconds * MS_PER_SECOND;
  }
  const parsedDateMs = Date.parse(raw.trim());
  return Number.isFinite(parsedDateMs) ? parsedDateMs : undefined;
}

export function parseRateLimitCooldown(
  status: number,
  headers: HeaderSource,
  body: string,
  nowMs = Date.now(),
): ParsedRateLimitCooldown | undefined {
  const isTooManyRequests = status === constants.HTTP_STATUS_TOO_MANY_REQUESTS;
  const isForbidden = status === constants.HTTP_STATUS_FORBIDDEN;
  const isGraphqlLimited = status === constants.HTTP_STATUS_OK && GRAPHQL_ERRORS_PATTERN.test(body);
  if (!isTooManyRequests && !isForbidden && !isGraphqlLimited) {
    return undefined;
  }

  const retryAfterUntilMs = parseRetryAfterMs(readHeaderValue(headers, "retry-after"), nowMs);
  if (retryAfterUntilMs !== undefined) {
    return { untilMs: retryAfterUntilMs, reason: `HTTP ${status} Retry-After` };
  }

  const remaining = parseNonNegativeInt(readHeaderValue(headers, "x-ratelimit-remaining"));
  const resetSec = parseNonNegativeInt(readHeaderValue(headers, "x-ratelimit-reset"));
  if (remaining === 0 && resetSec !== undefined) {
    return { untilMs: resetSec * MS_PER_SECOND, reason: `HTTP ${status} X-RateLimit-Reset` };
  }

  if (isTooManyRequests || RATE_LIMIT_BODY_PATTERN.test(body)) {
    return {
      untilMs: nowMs + DEFAULT_UNTIMED_COOLDOWN_MS,
      reason: `HTTP ${status} rate limit`,
    };
  }
  return undefined;
}

function clampUntilMs(untilMs: number, nowMs: number, maxCooldownMs: number): number | undefined {
  if (!Number.isFinite(untilMs) || !Number.isFinite(nowMs) || untilMs <= nowMs) {
    return undefined;
  }
  return Math.min(untilMs, nowMs + maxCooldownMs);
}

function parseLatchState(raw: string): CooldownLatchState | undefined {
  const obj = parseJsonRecord(raw);
  if (
    obj === undefined ||
    typeof obj.untilMs !== "number" ||
    !Number.isFinite(obj.untilMs) ||
    typeof obj.reason !== "string" ||
    typeof obj.recordedAtMs !== "number" ||
    !Number.isFinite(obj.recordedAtMs)
  ) {
    return undefined;
  }
  return { untilMs: obj.untilMs, reason: obj.reason, recordedAtMs: obj.recordedAtMs };
}

async function sleepMs(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withLatchLock<T>(lockPath: string, fn: () => Promise<T>): Promise<T> {
  await mkdir(dirname(lockPath), { recursive: true });
  let handle: Awaited<ReturnType<typeof open>> | undefined;
  for (let attempt = 0; attempt < MAX_LOCK_ATTEMPTS; attempt += 1) {
    try {
      handle = await open(lockPath, "wx", 0o600);
      break;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== "EEXIST") {
        throw error;
      }
      const lockStat = await stat(lockPath).catch(() => undefined);
      if (lockStat !== undefined && Date.now() - lockStat.mtimeMs > LOCK_STALE_MS) {
        await rm(lockPath, { force: true }).catch(() => undefined);
        continue;
      }
      await sleepMs(Math.min(LOCK_RETRY_MAX_MS, LOCK_RETRY_BASE_MS + attempt));
    }
  }
  if (handle === undefined) {
    throw new Error(`Timed out acquiring cooldown latch lock at ${lockPath}`);
  }
  try {
    return await fn();
  } finally {
    await handle.close().catch(() => undefined);
    await rm(lockPath, { force: true }).catch(() => undefined);
  }
}

export function createFileCooldownLatch(options: FileCooldownLatchOptions = {}): CooldownLatchPort {
  const filePath = options.filePath ?? resolveDefaultCachePath("cooldown-latch.json");
  const lockPath = `${filePath}.lock`;
  const maxCooldownMs = options.maxCooldownMs ?? DEFAULT_MAX_COOLDOWN_MS;
  if (!Number.isFinite(maxCooldownMs) || maxCooldownMs <= 0) {
    throw new RangeError("maxCooldownMs must be a positive finite number.");
  }

  const readActive = async (nowMs = Date.now()): Promise<CooldownLatchState | undefined> => {
    let raw: string;
    try {
      raw = await readFile(filePath, "utf8");
    } catch {
      return undefined;
    }
    const parsed = parseLatchState(raw);
    if (parsed === undefined || parsed.recordedAtMs > nowMs + maxCooldownMs) {
      await rm(filePath, { force: true }).catch(() => undefined);
      return undefined;
    }
    const boundedUntilMs = Math.min(parsed.untilMs, parsed.recordedAtMs + maxCooldownMs);
    const effectiveUntilMs = clampUntilMs(boundedUntilMs, nowMs, maxCooldownMs);
    if (effectiveUntilMs === undefined) {
      return undefined;
    }
    return {
      untilMs: effectiveUntilMs,
      reason: parsed.reason,
      recordedAtMs: parsed.recordedAtMs,
    };
  };

  return {
    readActive,

    async recordLimit(untilMs, reason, nowMs = Date.now()) {
      return withLatchLock(lockPath, async () => {
        const existing = await readActive(nowMs);
        const candidateUntilMs = clampUntilMs(untilMs, nowMs, maxCooldownMs);
        if (candidateUntilMs === undefined) {
          return existing;
        }
        if (existing !== undefined && existing.untilMs >= candidateUntilMs) {
          return existing;
        }
        const next: CooldownLatchState = {
          untilMs: candidateUntilMs,
          reason: reason.trim() || "rate limit",
          recordedAtMs: nowMs,
        };
        await writeAtomicFile0600(filePath, JSON.stringify(next));
        return next;
      });
    },

    async clear() {
      await withLatchLock(lockPath, async () => {
        await rm(filePath, { force: true });
      });
    },
  };
}

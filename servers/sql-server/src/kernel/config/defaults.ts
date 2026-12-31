import type {
  BoundScripts,
  BoundWrite,
  BreakerConfig,
  ConnectionConfig,
  DeadlockPriority,
  EncryptMode,
  LimitsConfig,
  RetryConfig,
  ScriptsMode,
} from "./types.ts";

export interface DefaultLimits {
  readonly requestTimeoutMs: number;
  readonly lockTimeoutMs: number;
  readonly rowCap: number;
}

export interface LimitsWithDefaults extends LimitsConfig {
  requestTimeoutMs: number;
  lockTimeoutMs: number;
  rowCap: number;
}

export interface EffectiveConnection extends ConnectionConfig {
  readonly encrypt: EncryptMode;
  readonly trustServerCertificate: boolean;
  readonly connectTimeoutMs: number;
  readonly poolMax: number;
  readonly idleTimeoutMs: number;
  readonly maxLifetimeMs: number;
}

export interface EffectiveLimits extends LimitsConfig {
  readonly requestTimeoutMs: number;
  readonly wallClockMs: number;
  readonly lockTimeoutMs: number;
  readonly rowCap: number;
  readonly deadlockPriority: DeadlockPriority;
  readonly maxResultChars: number;
}

export interface EffectiveRetry extends RetryConfig {
  readonly maxRetries: number;
  readonly baseDelayMs: number;
  readonly maxDelayMs: number;
}

export interface EffectiveBreaker extends BreakerConfig {
  readonly failureThreshold: number;
  readonly breakMs: number;
  readonly maxBreakMs: number;
}

export interface EffectiveSettings {
  readonly connection: Readonly<EffectiveConnection>;
  readonly limits: Readonly<EffectiveLimits>;
  readonly retry: Readonly<EffectiveRetry>;
  readonly breaker: Readonly<EffectiveBreaker>;
}

export interface EffectiveScriptLimits {
  readonly batchTimeoutMs: number;
  readonly totalMs: number;
  readonly lockTimeoutMs: number;
}

export interface EffectiveScriptSettings {
  readonly mode: ScriptsMode;
  readonly maxBytes: number;
  readonly limits: Readonly<EffectiveScriptLimits>;
}

export interface SettingsBinding {
  readonly connection?: ConnectionConfig;
  readonly limits?: LimitsConfig;
  readonly retry?: RetryConfig;
  readonly breaker?: BreakerConfig;
  readonly write?: Pick<BoundWrite, "limits">;
  readonly scripts?: BoundScripts;
}

export const DEFAULT_LIMITS: Readonly<DefaultLimits> = Object.freeze({
  requestTimeoutMs: 30_000,
  lockTimeoutMs: 5_000,
  rowCap: 1_000,
});
export const POOL_MAX = 2;
export const IDLE_TIMEOUT_MS = 120_000;
export const MAX_LIFETIME_MS = 300_000;
export const CONNECT_TIMEOUT_MS = 15_000;
export const ENCRYPT: EncryptMode = "mandatory";
export const ISOLATION_LEVEL = "READ COMMITTED";
export const DEADLOCK_PRIORITY: DeadlockPriority = "LOW";
export const MAX_RESULT_CHARS = 50_000;
export const RETRY_MAX_RETRIES = 1;
export const RETRY_BASE_DELAY_MS = 5_000;
export const RETRY_MAX_DELAY_MS = 60_000;
export const BREAKER_FAILURE_THRESHOLD = 5;
export const BREAKER_BREAK_MS = 30_000;
export const BREAKER_MAX_BREAK_MS = 300_000;
export const SECRET_COMMAND_TIMEOUT_MS = 8_000;
export const SECRET_COMMAND_MAX_STDOUT_BYTES = 65_536;
export const SECRET_CACHE_ACL_TIMEOUT_MS = 20_000;
export const PREVIEW_TOKEN_LIFETIME_MS = 600_000;
export const SCRIPT_MAX_BYTES = 262_144;
export const SCRIPT_TOKEN_LIFETIME_MS = 600_000;
export const SCRIPT_BATCH_TIMEOUT_MS = 15_000;
export const SCRIPT_TOTAL_MS = 60_000;
export const SCRIPT_LOCK_TIMEOUT_MS = 3_000;
export const BEFORE_IMAGE_RETENTION_DAYS = 30;

export const withDefaultLimits = (limits?: LimitsConfig): LimitsWithDefaults => {
  const merged: LimitsWithDefaults = { ...DEFAULT_LIMITS, ...limits };
  if (limits?.lockTimeoutMs === undefined) {
    merged.lockTimeoutMs = Math.min(
      DEFAULT_LIMITS.lockTimeoutMs,
      Math.floor(merged.requestTimeoutMs / 2),
    );
  }
  return merged;
};

export function scriptSettings(binding: Pick<SettingsBinding, "scripts">): EffectiveScriptSettings {
  const scripts = binding.scripts ?? {};
  return Object.freeze({
    mode: scripts.mode ?? "off",
    maxBytes: scripts.maxBytes ?? SCRIPT_MAX_BYTES,
    limits: Object.freeze({
      batchTimeoutMs: SCRIPT_BATCH_TIMEOUT_MS,
      totalMs: SCRIPT_TOTAL_MS,
      lockTimeoutMs: SCRIPT_LOCK_TIMEOUT_MS,
      ...scripts.limits,
    }),
  });
}

export const writeSettings = (binding: SettingsBinding): EffectiveSettings =>
  effectiveSettings({ ...binding, limits: { ...binding.limits, ...binding.write?.limits } });

export function effectiveSettings(binding: SettingsBinding): EffectiveSettings {
  const connection: EffectiveConnection = {
    encrypt: ENCRYPT,
    trustServerCertificate: false,
    connectTimeoutMs: CONNECT_TIMEOUT_MS,
    poolMax: POOL_MAX,
    idleTimeoutMs: IDLE_TIMEOUT_MS,
    maxLifetimeMs: MAX_LIFETIME_MS,
    ...binding.connection,
  };
  const baseLimits = {
    deadlockPriority: DEADLOCK_PRIORITY,
    maxResultChars: MAX_RESULT_CHARS,
    ...withDefaultLimits(binding.limits),
  };
  const limits: EffectiveLimits = {
    ...baseLimits,
    wallClockMs:
      baseLimits.wallClockMs ?? baseLimits.requestTimeoutMs + connection.connectTimeoutMs,
  };
  return Object.freeze({
    connection: Object.freeze(connection),
    limits: Object.freeze(limits),
    retry: Object.freeze({
      maxRetries: RETRY_MAX_RETRIES,
      baseDelayMs: RETRY_BASE_DELAY_MS,
      maxDelayMs: RETRY_MAX_DELAY_MS,
      ...binding.retry,
    }),
    breaker: Object.freeze({
      failureThreshold: BREAKER_FAILURE_THRESHOLD,
      breakMs: BREAKER_BREAK_MS,
      maxBreakMs: BREAKER_MAX_BREAK_MS,
      ...binding.breaker,
    }),
  });
}

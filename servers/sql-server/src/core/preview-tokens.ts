import {
  CONNECT_TIMEOUT_MS,
  DEADLOCK_PRIORITY,
  DEFAULT_LIMITS,
  ENCRYPT,
  IDLE_TIMEOUT_MS,
  type LimitsConfig,
  MAX_LIFETIME_MS,
  MAX_RESULT_CHARS,
  POOL_MAX,
} from "./config.ts";
import { ToolInputError } from "./outcomes.ts";
import type { BoundEnvironment } from "./policy.ts";

interface EffectiveLimits {
  readonly requestTimeoutMs: number;
  readonly lockTimeoutMs: number;
  readonly wallClockMs: number;
  readonly rowCap: number;
  readonly maxResultChars: number;
  readonly deadlockPriority: string;
  readonly maxDop?: number;
  readonly maxGrantPercent?: number;
  readonly maxStatementChars?: number;
}

interface EffectiveConnection {
  readonly encrypt: "strict" | "mandatory" | "optional";
  readonly trustServerCertificate: boolean;
  readonly hostNameInCertificate?: string;
  readonly caFile?: string;
  readonly connectTimeoutMs: number;
  readonly poolMax: number;
  readonly idleTimeoutMs: number;
  readonly maxLifetimeMs: number;
  readonly appName?: string;
}

export interface EffectiveSettings {
  readonly limits: EffectiveLimits;
  readonly connection: EffectiveConnection;
}

function resolveConnection(c: BoundEnvironment["connection"]): EffectiveConnection {
  return Object.freeze({
    encrypt: c.encrypt ?? ENCRYPT,
    trustServerCertificate: c.trustServerCertificate ?? false,
    connectTimeoutMs: c.connectTimeoutMs ?? CONNECT_TIMEOUT_MS,
    poolMax: c.poolMax ?? POOL_MAX,
    idleTimeoutMs: c.idleTimeoutMs ?? IDLE_TIMEOUT_MS,
    maxLifetimeMs: c.maxLifetimeMs ?? MAX_LIFETIME_MS,
    ...(c.hostNameInCertificate === undefined
      ? {}
      : { hostNameInCertificate: c.hostNameInCertificate }),
    ...(c.caFile === undefined ? {} : { caFile: c.caFile }),
    ...(c.appName === undefined ? {} : { appName: c.appName }),
  });
}

function resolveLimits(m: LimitsConfig, connectTimeoutMs: number): EffectiveLimits {
  const requestTimeoutMs = m.requestTimeoutMs ?? DEFAULT_LIMITS.requestTimeoutMs;
  const lockTimeoutMs =
    m.lockTimeoutMs ?? Math.min(DEFAULT_LIMITS.lockTimeoutMs, Math.floor(requestTimeoutMs / 2));
  return Object.freeze({
    requestTimeoutMs,
    lockTimeoutMs,
    wallClockMs: m.wallClockMs ?? requestTimeoutMs + connectTimeoutMs,
    rowCap: m.rowCap ?? DEFAULT_LIMITS.rowCap,
    maxResultChars: m.maxResultChars ?? MAX_RESULT_CHARS,
    deadlockPriority: m.deadlockPriority ?? DEADLOCK_PRIORITY,
    ...(m.maxDop === undefined ? {} : { maxDop: m.maxDop }),
    ...(m.maxGrantPercent === undefined ? {} : { maxGrantPercent: m.maxGrantPercent }),
    ...(m.maxStatementChars === undefined ? {} : { maxStatementChars: m.maxStatementChars }),
  });
}

export function resolveEffectiveSettings(
  binding: Pick<BoundEnvironment, "limits" | "connection">,
  overrideLimits?: LimitsConfig,
): EffectiveSettings {
  const connection = resolveConnection(binding.connection);
  const limits = resolveLimits(
    { ...binding.limits, ...overrideLimits },
    connection.connectTimeoutMs,
  );
  return Object.freeze({ limits, connection });
}

interface PreviewTokenKey {
  readonly environment: string;
  readonly database: string;
  readonly sql: string;
  readonly expectedRows: number;
}

export interface PreviewTokenStore {
  issue(
    key: PreviewTokenKey,
    options: { readonly now: number; readonly lifetimeMs: number },
  ): string;
  take(
    token: string,
    key: PreviewTokenKey,
    options: { readonly now: number },
  ): "ok" | "expired" | "mismatch";
}

export function createPreviewTokenStore(
  nextId: () => string = () => globalThis.crypto.randomUUID(),
): PreviewTokenStore {
  const tokens = new Map<string, { readonly signature: string; readonly expiresAt: number }>();
  const sign = (key: PreviewTokenKey): string =>
    JSON.stringify([key.environment, key.database, key.sql, key.expectedRows]);
  return {
    issue(key, { now, lifetimeMs }) {
      const token = nextId();
      tokens.set(token, { signature: sign(key), expiresAt: now + lifetimeMs });
      return token;
    },
    take(token, key, { now }) {
      const entry = tokens.get(token);
      if (entry === undefined) {
        return "mismatch";
      }
      tokens.delete(token);
      if (now > entry.expiresAt) {
        return "expired";
      }
      return entry.signature === sign(key) ? "ok" : "mismatch";
    },
  };
}

export function verifyPreviewToken(
  store: PreviewTokenStore,
  binding: BoundEnvironment,
  input: {
    readonly database: string;
    readonly sql: string;
    readonly expectedRows: number;
    readonly previewToken?: string | undefined;
    readonly now: number;
  },
): void {
  const confirmAbove = binding.write?.confirmAbove;
  if (confirmAbove === undefined || input.expectedRows <= confirmAbove) {
    return;
  }
  if (input.previewToken === undefined) {
    throw new ToolInputError(
      `expectedRows exceeds confirmAbove (${confirmAbove}); pass previewToken`,
      { code: "preview-token-required", environment: binding.environment },
    );
  }
  const verdict = store.take(
    input.previewToken,
    {
      environment: binding.environment,
      database: input.database,
      sql: input.sql,
      expectedRows: input.expectedRows,
    },
    { now: input.now },
  );
  if (verdict !== "ok") {
    const expired = verdict === "expired";
    throw new ToolInputError(
      expired ? "previewToken expired" : "previewToken mismatch or already used",
      {
        code: expired ? "preview-token-expired" : "preview-token-mismatch",
        environment: binding.environment,
      },
    );
  }
}

export function describeEnvironment(binding: BoundEnvironment): Record<string, unknown> {
  const effective = resolveEffectiveSettings(binding);
  const writeLimits =
    binding.write === undefined
      ? undefined
      : resolveEffectiveSettings(binding, binding.write.limits).limits;
  return {
    environment: binding.environment,
    databases: [...binding.databases],
    defaultDatabase: binding.defaultDatabase ?? null,
    readMode: binding.readMode,
    local: binding.local,
    expect:
      binding.expect === undefined
        ? null
        : {
            serverName: binding.expect.serverName ?? null,
            engineEdition: binding.expect.engineEdition ?? null,
          },
    read: {
      validate: binding.read.validate,
      ...(binding.read.reader === undefined ? {} : { reader: binding.read.reader }),
    },
    write: {
      enabled: binding.write !== undefined && binding.write.mode === "approve",
      mode: binding.write?.mode ?? null,
      maxRows: binding.write?.maxRows ?? null,
      ...(binding.write?.confirmAbove === undefined
        ? {}
        : { confirmAbove: binding.write.confirmAbove }),
      ...(writeLimits === undefined
        ? {}
        : {
            limits: {
              requestTimeoutMs: writeLimits.requestTimeoutMs,
              lockTimeoutMs: writeLimits.lockTimeoutMs,
              wallClockMs: writeLimits.wallClockMs,
            },
          }),
    },
    limits: {
      requestTimeoutMs: effective.limits.requestTimeoutMs,
      wallClockMs: effective.limits.wallClockMs,
      lockTimeoutMs: effective.limits.lockTimeoutMs,
      rowCap: effective.limits.rowCap,
      maxResultChars: effective.limits.maxResultChars,
      deadlockPriority: effective.limits.deadlockPriority,
      maxDop: effective.limits.maxDop ?? null,
      maxGrantPercent: effective.limits.maxGrantPercent ?? null,
      maxStatementChars: effective.limits.maxStatementChars ?? null,
    },
    connection: {
      encrypt: effective.connection.encrypt,
      trustServerCertificate: effective.connection.trustServerCertificate,
      hostNameInCertificate: effective.connection.hostNameInCertificate ?? null,
      caFile: effective.connection.caFile !== undefined,
      connectTimeoutMs: effective.connection.connectTimeoutMs,
      poolMax: effective.connection.poolMax,
      idleTimeoutMs: effective.connection.idleTimeoutMs,
      maxLifetimeMs: effective.connection.maxLifetimeMs,
    },
  };
}

import {
  type EffectiveScriptLimits,
  type EffectiveSettings,
  effectiveSettings,
  scriptSettings,
  writeSettings,
} from "./defaults.ts";
import type {
  DeadlockPriority,
  EncryptMode,
  EnvironmentBinding,
  ReadMode,
  ScriptsMode,
  WriteMode,
} from "./types.ts";

export interface DescribedWriteLimits {
  readonly requestTimeoutMs: number;
  readonly lockTimeoutMs: number;
  readonly wallClockMs: number;
}

export interface DescribedScripts {
  readonly mode: ScriptsMode;
  readonly maxBytes?: number;
  readonly limits?: EffectiveScriptLimits;
}

export interface DescribedSettings {
  readonly limits: {
    readonly requestTimeoutMs: number;
    readonly wallClockMs: number;
    readonly lockTimeoutMs: number;
    readonly rowCap: number;
    readonly maxResultChars: number;
    readonly deadlockPriority: DeadlockPriority;
    readonly maxDop: number | null;
    readonly maxGrantPercent: number | null;
    readonly maxQueue: number | null;
    readonly maxInFlight: number | null;
    readonly maxStatementChars: number | null;
  };
  readonly connection: {
    readonly encrypt: EncryptMode;
    readonly trustServerCertificate: boolean;
    readonly hostNameInCertificate: string | null;
    readonly caFile: boolean;
    readonly connectTimeoutMs: number;
    readonly poolMax: number;
    readonly idleTimeoutMs: number;
    readonly maxLifetimeMs: number;
  };
}

export interface EnvironmentDescription extends DescribedSettings {
  readonly environment: string;
  readonly databases: string[];
  readonly defaultDatabase: string | null;
  readonly readMode: ReadMode;
  readonly local: boolean;
  readonly expect: {
    readonly serverName: string | null;
    readonly engineEdition: number | null;
  } | null;
  readonly read: {
    readonly validate: boolean;
    readonly reader?: string;
  };
  readonly write: {
    readonly enabled: boolean;
    readonly mode: WriteMode | null;
    readonly maxRows: number | null;
    readonly limits?: DescribedWriteLimits;
  };
  readonly scripts: DescribedScripts;
}

export const describeEnvironment = (binding: EnvironmentBinding): EnvironmentDescription => ({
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
    enabled: binding.write !== undefined && binding.write.mode !== "off",
    mode: binding.write?.mode ?? null,
    maxRows: binding.write?.maxRows ?? null,
    ...(binding.write === undefined ? {} : { limits: writeLimits(binding) }),
  },
  scripts: describeScripts(binding),
  ...describeSettings(effectiveSettings(binding)),
});

function writeLimits(binding: EnvironmentBinding): DescribedWriteLimits {
  const { requestTimeoutMs, lockTimeoutMs, wallClockMs } = writeSettings(binding).limits;
  return { requestTimeoutMs, lockTimeoutMs, wallClockMs };
}

function describeScripts(binding: EnvironmentBinding): DescribedScripts {
  const { mode, maxBytes, limits } = scriptSettings(binding);
  return mode === "approve" ? { mode, maxBytes, limits: { ...limits } } : { mode };
}

function describeSettings({ limits, connection }: EffectiveSettings): DescribedSettings {
  return {
    limits: {
      requestTimeoutMs: limits.requestTimeoutMs,
      wallClockMs: limits.wallClockMs,
      lockTimeoutMs: limits.lockTimeoutMs,
      rowCap: limits.rowCap,
      maxResultChars: limits.maxResultChars,
      deadlockPriority: limits.deadlockPriority,
      maxDop: limits.maxDop ?? null,
      maxGrantPercent: limits.maxGrantPercent ?? null,
      maxQueue: limits.maxQueue ?? null,
      maxInFlight: limits.maxInFlight ?? null,
      maxStatementChars: limits.maxStatementChars ?? null,
    },
    connection: {
      encrypt: connection.encrypt,
      trustServerCertificate: connection.trustServerCertificate,
      hostNameInCertificate: connection.hostNameInCertificate ?? null,
      caFile: connection.caFile !== undefined,
      connectTimeoutMs: connection.connectTimeoutMs,
      poolMax: connection.poolMax,
      idleTimeoutMs: connection.idleTimeoutMs,
      maxLifetimeMs: connection.maxLifetimeMs,
    },
  };
}

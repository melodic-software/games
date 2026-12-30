export type EncryptMode = "strict" | "mandatory" | "optional";

export type ReadMode = "read-only-principal" | "filtered-admin" | "impersonated-reader";

export type DeadlockPriority = "LOW" | "NORMAL" | "HIGH" | number;

export type WriteMode = "off" | "approve";

export type ScriptsMode = "off" | "approve";

interface EnvSecretRef {
  readonly env: string;
}

interface CommandSecretRef {
  readonly command: readonly string[];
  readonly timeoutMs?: number;
  readonly maxStdoutBytes?: number;
  readonly allowedEnv?: readonly string[];
  readonly cacheLastKnownGood?: boolean;
  readonly maxAgeMs?: number;
}

export type SecretRef = EnvSecretRef | CommandSecretRef;

interface SqlLoginAuth {
  readonly type: "sql-login";
  readonly user: SecretRef;
  readonly password: SecretRef;
}

interface EntraDefaultAuth {
  readonly type: "entra-default";
  readonly clientId?: string;
  readonly tenantId?: string;
}

export type AuthConfig = SqlLoginAuth | EntraDefaultAuth;

export interface LimitsConfig {
  readonly requestTimeoutMs?: number;
  readonly wallClockMs?: number;
  readonly lockTimeoutMs?: number;
  readonly rowCap?: number;
  readonly deadlockPriority?: DeadlockPriority;
  readonly maxDop?: number;
  readonly maxGrantPercent?: number;
  readonly maxQueue?: number;
  readonly maxInFlight?: number;
  readonly maxResultChars?: number;
  readonly maxStatementChars?: number;
}

interface WriteLimitsConfig {
  readonly requestTimeoutMs?: number;
  readonly lockTimeoutMs?: number;
  readonly wallClockMs?: number;
}

export interface ScriptLimitsConfig {
  readonly batchTimeoutMs?: number;
  readonly totalMs?: number;
  readonly lockTimeoutMs?: number;
}

export interface ConnectionConfig {
  readonly encrypt?: EncryptMode;
  readonly trustServerCertificate?: boolean;
  readonly hostNameInCertificate?: string;
  readonly caFile?: string;
  readonly connectTimeoutMs?: number;
  readonly appName?: string;
  readonly poolMax?: number;
  readonly idleTimeoutMs?: number;
  readonly maxLifetimeMs?: number;
}

export interface RetryConfig {
  readonly maxRetries?: number;
  readonly baseDelayMs?: number;
  readonly maxDelayMs?: number;
}

export interface BreakerConfig {
  readonly enabled?: boolean;
  readonly failureThreshold?: number;
  readonly breakMs?: number;
  readonly maxBreakMs?: number;
}

interface ReadConfig {
  readonly validate?: boolean;
  readonly reader?: string;
}

export interface MergedReadConfig {
  readonly validate: boolean;
  readonly reader?: string;
}

interface ExpectConfig {
  readonly serverName?: string;
  readonly engineEdition?: number;
}

interface AuditScriptsFlagsConfig {
  readonly keepText?: boolean;
}

export interface AuditFlagsConfig {
  readonly keepText?: boolean;
  readonly scripts?: AuditScriptsFlagsConfig;
}

export interface WriteDefaultsConfig {
  readonly maxRows?: number;
  readonly confirmAbove?: number;
  readonly limits?: WriteLimitsConfig;
}

export interface ScriptsDefaultsConfig {
  readonly maxBytes?: number;
  readonly limits?: ScriptLimitsConfig;
}

export interface WriteConfig extends WriteDefaultsConfig {
  readonly auth: AuthConfig;
  readonly mode?: WriteMode;
  readonly previewTokenLifetimeMs?: number;
}

export interface ScriptsConfig extends ScriptsDefaultsConfig {
  readonly mode?: ScriptsMode;
}

export interface DefaultsConfig extends LimitsConfig {
  readonly write?: WriteDefaultsConfig;
  readonly scripts?: ScriptsDefaultsConfig;
  readonly acceptedClients?: readonly string[];
  readonly audit?: AuditFlagsConfig;
  readonly limits?: LimitsConfig;
  readonly readMode?: ReadMode;
  readonly read?: ReadConfig;
  readonly connection?: ConnectionConfig;
  readonly retry?: RetryConfig;
  readonly breaker?: BreakerConfig;
}

export interface ProcessLimitsConfig {
  readonly maxPools?: number;
  readonly maxInFlightPerHost?: number;
}

interface TopAuditConfig {
  readonly dir: string;
  readonly beforeImageRetentionDays?: number;
}

interface TopStatsConfig {
  readonly dir: string;
}

export interface EnvironmentConfig {
  readonly server: string;
  readonly port: number | undefined;
  readonly databases: readonly string[];
  readonly defaultDatabase?: string;
  readonly readMode?: ReadMode;
  readonly allowedProjectRoots?: readonly string[];
  readonly local?: boolean;
  readonly read?: ReadConfig;
  readonly expect?: ExpectConfig;
  readonly connection?: ConnectionConfig;
  readonly auth: AuthConfig;
  readonly limits?: LimitsConfig;
  readonly retry?: RetryConfig;
  readonly breaker?: BreakerConfig;
  readonly acceptedClients?: readonly string[];
  readonly audit?: AuditFlagsConfig;
  readonly scripts?: ScriptsConfig;
  readonly write?: WriteConfig;
}

export interface SqlServerConfig {
  readonly $schema?: string;
  readonly schemaVersion: 1;
  readonly defaults?: DefaultsConfig;
  readonly limits?: ProcessLimitsConfig;
  readonly audit?: TopAuditConfig;
  readonly stats?: TopStatsConfig;
  readonly allowedProjectRoots?: readonly string[];
  readonly environments: Readonly<Record<string, EnvironmentConfig>>;
}

export interface BoundAudit {
  readonly keepText: boolean;
  readonly scripts?: Readonly<{ keepText: boolean }>;
}

export interface BoundWrite {
  readonly auth: AuthConfig;
  readonly mode: WriteMode | undefined;
  readonly maxRows: number | undefined;
  readonly confirmAbove?: number;
  readonly previewTokenLifetimeMs?: number;
  readonly limits?: Readonly<WriteLimitsConfig>;
}

export interface BoundScripts {
  readonly mode?: ScriptsMode;
  readonly maxBytes?: number;
  readonly limits?: Readonly<ScriptLimitsConfig>;
}

export interface EnvironmentBinding {
  readonly allowedProjectRoots?: readonly string[];
  readonly environment: string;
  readonly server: string;
  readonly port: number | undefined;
  readonly databases: readonly string[];
  readonly allows: (name: string) => boolean;
  readonly defaultDatabase?: string;
  readonly defaultDatabaseRemoved?: boolean;
  readonly writeNeedsDatabase?: boolean;
  readonly auth: AuthConfig;
  readonly limits: Readonly<LimitsConfig>;
  readonly readMode: ReadMode;
  readonly read: Readonly<MergedReadConfig>;
  readonly local: boolean;
  readonly expect?: Readonly<ExpectConfig>;
  readonly connection: Readonly<ConnectionConfig>;
  readonly retry?: Readonly<RetryConfig>;
  readonly breaker?: Readonly<BreakerConfig>;
  readonly acceptedClients?: readonly string[];
  readonly audit?: BoundAudit;
  readonly write?: Readonly<BoundWrite>;
  readonly scripts?: Readonly<BoundScripts>;
}

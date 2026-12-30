export const WRITE_MAX_ROWS_CEILING = 2_147_483_647;
export const DEFAULT_WRITE_MODE = "off" as const;
export const DEFAULT_WRITE_MAX_ROWS = 100;

export const DEFAULT_LIMITS = Object.freeze({
  requestTimeoutMs: 30_000,
  lockTimeoutMs: 5_000,
  rowCap: 1_000,
});

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

interface EnvRef {
  readonly env: string;
}

export type AuthConfig =
  | { readonly type: "sql-login"; readonly user: EnvRef; readonly password: EnvRef }
  | {
      readonly type: "entra-default";
      readonly clientId?: string | undefined;
      readonly tenantId?: string | undefined;
    };

export type ReadMode = "read-only-principal" | "impersonated-reader" | "filtered-admin";

export interface LimitsConfig {
  readonly requestTimeoutMs?: number | undefined;
  readonly wallClockMs?: number | undefined;
  readonly lockTimeoutMs?: number | undefined;
  readonly rowCap?: number | undefined;
  readonly deadlockPriority?: string | undefined;
  readonly maxDop?: number | undefined;
  readonly maxGrantPercent?: number | undefined;
  readonly maxResultChars?: number | undefined;
  readonly maxStatementChars?: number | undefined;
}

export interface ConnectionConfig {
  readonly encrypt?: "strict" | "mandatory" | "optional" | undefined;
  readonly trustServerCertificate?: boolean | undefined;
  readonly hostNameInCertificate?: string | undefined;
  readonly caFile?: string | undefined;
  readonly connectTimeoutMs?: number | undefined;
  readonly poolMax?: number | undefined;
  readonly idleTimeoutMs?: number | undefined;
  readonly maxLifetimeMs?: number | undefined;
  readonly appName?: string | undefined;
}

export interface ExpectConfig {
  readonly serverName?: string | undefined;
  readonly engineEdition?: number | undefined;
}

interface WriteConfig {
  readonly auth: AuthConfig;
  readonly mode?: "off" | "approve" | undefined;
  readonly maxRows?: number | undefined;
  readonly confirmAbove?: number | undefined;
  readonly previewTokenLifetimeMs?: number | undefined;
  readonly limits?: LimitsConfig | undefined;
}

export interface ResolvedWriteConfig {
  readonly auth: AuthConfig;
  readonly mode: "off" | "approve";
  readonly maxRows: number;
  readonly confirmAbove?: number | undefined;
  readonly previewTokenLifetimeMs?: number | undefined;
  readonly limits?: LimitsConfig | undefined;
}

export interface EnvironmentConfig {
  readonly server: string;
  readonly port?: number | undefined;
  readonly instanceName?: string | undefined;
  readonly databases: readonly string[];
  readonly defaultDatabase?: string | undefined;
  readonly auth: AuthConfig;
  readonly local?: boolean | undefined;
  readonly expect?: ExpectConfig | undefined;
  readonly readMode?: ReadMode | undefined;
  readonly read?:
    | { readonly validate?: boolean | undefined; readonly reader?: string | undefined }
    | undefined;
  readonly connection?: ConnectionConfig | undefined;
  readonly limits?: LimitsConfig | undefined;
  readonly write?: WriteConfig | undefined;
  readonly acceptedClients?: readonly string[] | undefined;
  readonly allowedProjectRoots?: readonly string[] | undefined;
  readonly audit?: { readonly keepText?: boolean | undefined } | undefined;
}

export interface DefaultsConfig {
  readonly readMode?: ReadMode | undefined;
  readonly read?:
    | { readonly validate?: boolean | undefined; readonly reader?: string | undefined }
    | undefined;
  readonly connection?: ConnectionConfig | undefined;
  readonly limits?: LimitsConfig | undefined;
  readonly write?:
    | {
        readonly mode?: "off" | "approve" | undefined;
        readonly maxRows?: number | undefined;
        readonly confirmAbove?: number | undefined;
        readonly previewTokenLifetimeMs?: number | undefined;
        readonly limits?: LimitsConfig | undefined;
      }
    | undefined;
  readonly acceptedClients?: readonly string[] | undefined;
  readonly audit?: { readonly keepText?: boolean | undefined } | undefined;
}

import { z } from "zod";

import {
  assertNoLiteralSecrets,
  ConfigError,
  DEFAULT_LIMITS,
  type DefaultsConfig,
  type EnvironmentConfig,
  validateEnvironmentSemantics,
  WRITE_MAX_ROWS_CEILING,
} from "./config-rules.ts";
import { isPlainRecord } from "./outcomes.ts";

export {
  type AuthConfig,
  ConfigError,
  type ConnectionConfig,
  DEFAULT_LIMITS,
  DEFAULT_WRITE_MAX_ROWS,
  DEFAULT_WRITE_MODE,
  type EnvironmentConfig,
  type ExpectConfig,
  isLoopbackHost,
  type LimitsConfig,
  principalKey,
  type ReadMode,
  type ResolvedWriteConfig,
  sharesReadPrincipal,
  WRITE_MAX_ROWS_CEILING,
} from "./config-rules.ts";

export const POOL_MAX = 2;
export const IDLE_TIMEOUT_MS = 120_000;
export const MAX_LIFETIME_MS = 300_000;
export const CONNECT_TIMEOUT_MS = 15_000;
export const MAX_RESULT_CHARS = 50_000;
export const PREVIEW_TOKEN_LIFETIME_MS = 600_000;
export const DEADLOCK_PRIORITY = "LOW";
export const ENCRYPT = "mandatory" as const;

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
const DEADLOCK_RE = /^(LOW|NORMAL|HIGH|-?(10|[0-9]))$/;

const EnvRefSchema = z.strictObject({
  env: z.string().regex(ENV_NAME, "env must be a valid environment variable name"),
});

const AuthSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("sql-login"),
    user: EnvRefSchema,
    password: EnvRefSchema,
  }),
  z.strictObject({
    type: z.literal("entra-default"),
    clientId: z.string().min(1).optional(),
    tenantId: z.string().min(1).optional(),
  }),
]);

const LimitsSchema = z.strictObject({
  requestTimeoutMs: z.number().int().min(100).optional(),
  wallClockMs: z.number().int().min(100).optional(),
  lockTimeoutMs: z.number().int().min(-1).optional(),
  rowCap: z.number().int().min(1).optional(),
  deadlockPriority: z.string().regex(DEADLOCK_RE).optional(),
  maxDop: z.number().int().min(0).optional(),
  maxGrantPercent: z.number().positive().max(100).optional(),
  maxResultChars: z.number().int().min(1_000).optional(),
  maxStatementChars: z.number().int().min(1).optional(),
});

const ConnectionSchema = z.strictObject({
  encrypt: z.enum(["strict", "mandatory", "optional"]).optional(),
  trustServerCertificate: z.boolean().optional(),
  hostNameInCertificate: z.string().min(1).optional(),
  caFile: z.string().min(1).optional(),
  connectTimeoutMs: z.number().int().min(100).optional(),
  poolMax: z.number().int().min(1).max(32).optional(),
  idleTimeoutMs: z.number().int().min(1_000).optional(),
  maxLifetimeMs: z.number().int().min(1_000).optional(),
  appName: z.string().min(1).max(128).optional(),
});

const ExpectSchema = z
  .strictObject({
    serverName: z.string().min(1).optional(),
    engineEdition: z.number().int().min(1).optional(),
  })
  .refine((val) => val.serverName !== undefined || val.engineEdition !== undefined, {
    message: "expect must specify serverName or engineEdition",
  });

const WriteDefaultsSchema = z.strictObject({
  mode: z.enum(["off", "approve"]).optional(),
  maxRows: z.number().int().min(0).max(WRITE_MAX_ROWS_CEILING).optional(),
  confirmAbove: z.number().int().min(0).max(WRITE_MAX_ROWS_CEILING).optional(),
  previewTokenLifetimeMs: z.number().int().min(1_000).optional(),
  limits: LimitsSchema.optional(),
});

const WriteBlockSchema = z.strictObject({
  auth: AuthSchema,
  mode: z.enum(["off", "approve"]).optional(),
  maxRows: z.number().int().min(0).max(WRITE_MAX_ROWS_CEILING).optional(),
  confirmAbove: z.number().int().min(0).max(WRITE_MAX_ROWS_CEILING).optional(),
  previewTokenLifetimeMs: z.number().int().min(1_000).optional(),
  limits: LimitsSchema.optional(),
});

const ReadBlockSchema = z.strictObject({
  validate: z.boolean().optional(),
  reader: z.string().min(1).optional(),
});

const ReadModeSchema = z.enum(["read-only-principal", "impersonated-reader", "filtered-admin"]);

const EnvSchema = z.strictObject({
  server: z.string().min(1),
  port: z.number().int().min(1).max(65_535).optional(),
  instanceName: z.string().min(1).optional(),
  databases: z.array(z.string().min(1)).min(1),
  defaultDatabase: z.string().min(1).optional(),
  auth: AuthSchema,
  local: z.boolean().optional(),
  expect: ExpectSchema.optional(),
  readMode: ReadModeSchema.optional(),
  read: ReadBlockSchema.optional(),
  connection: ConnectionSchema.optional(),
  limits: LimitsSchema.optional(),
  write: WriteBlockSchema.optional(),
  acceptedClients: z.array(z.string().min(1)).min(1).optional(),
  allowedProjectRoots: z.array(z.string().min(1)).min(1).optional(),
  audit: z.strictObject({ keepText: z.boolean().optional() }).optional(),
});

const DefaultsSchema = z.strictObject({
  readMode: ReadModeSchema.optional(),
  read: ReadBlockSchema.optional(),
  connection: ConnectionSchema.optional(),
  limits: LimitsSchema.optional(),
  write: WriteDefaultsSchema.optional(),
  acceptedClients: z.array(z.string().min(1)).min(1).optional(),
  audit: z.strictObject({ keepText: z.boolean().optional() }).optional(),
});

const ConfigSchema = z.strictObject({
  schemaVersion: z.literal(1),
  allowedProjectRoots: z.array(z.string().min(1)).min(1).optional(),
  audit: z.strictObject({ dir: z.string().min(1), keepText: z.boolean().optional() }).optional(),
  stats: z.strictObject({ dir: z.string().min(1) }).optional(),
  defaults: DefaultsSchema.optional(),
  environments: z
    .record(z.string().min(1), EnvSchema)
    .refine((envs) => Object.keys(envs).length > 0, {
      message: "environments must contain at least one entry",
    }),
});

export interface SqlServerConfig {
  readonly schemaVersion: 1;
  readonly allowedProjectRoots?: readonly string[] | undefined;
  readonly audit?: { readonly dir: string; readonly keepText?: boolean | undefined } | undefined;
  readonly stats?: { readonly dir: string } | undefined;
  readonly defaults?: DefaultsConfig | undefined;
  readonly environments: Readonly<Record<string, EnvironmentConfig>>;
}

export function parseConfig(raw: unknown): SqlServerConfig {
  if (!isPlainRecord(raw)) {
    throw new ConfigError("config must be a JSON object");
  }
  assertNoLiteralSecrets(raw, "");
  const parsed = ConfigSchema.safeParse(raw);
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join("/")}: ${issue.message}`);
    throw new ConfigError(`invalid config:\n${details.join("\n")}`);
  }
  const errors: string[] = [];
  for (const [name, entry] of Object.entries(parsed.data.environments)) {
    validateEnvironmentSemantics(name, entry, parsed.data.defaults, errors);
  }
  if (errors.length > 0) {
    throw new ConfigError(`config violates semantic rules:\n${errors.join("\n")}`);
  }
  return parsed.data;
}

export function parseConfigText(text: string, source: string): SqlServerConfig {
  let raw: unknown;
  try {
    raw = JSON.parse(text.startsWith("\uFEFF") ? text.slice(1) : text);
  } catch {
    throw new ConfigError(`cannot parse ${source}: invalid JSON`);
  }
  return parseConfig(raw);
}

export const ALL_DEFAULT_NUMBERS: readonly number[] = Object.freeze([
  DEFAULT_LIMITS.requestTimeoutMs,
  DEFAULT_LIMITS.lockTimeoutMs,
  DEFAULT_LIMITS.rowCap,
  POOL_MAX,
  IDLE_TIMEOUT_MS,
  MAX_LIFETIME_MS,
  CONNECT_TIMEOUT_MS,
  MAX_RESULT_CHARS,
  PREVIEW_TOKEN_LIFETIME_MS,
]);

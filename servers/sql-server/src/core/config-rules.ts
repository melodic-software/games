import {
  type AuthConfig,
  ConfigError,
  type ConnectionConfig,
  DEFAULT_LIMITS,
  DEFAULT_WRITE_MODE,
  type DefaultsConfig,
  type EnvironmentConfig,
  type LimitsConfig,
  type ReadMode,
} from "./config-types.ts";
import { isPlainRecord } from "./outcomes.ts";
import { allowListItemReason, compileAllowList, unsafeNameReason } from "./patterns.ts";

export {
  type AuthConfig,
  ConfigError,
  type ConnectionConfig,
  DEFAULT_LIMITS,
  DEFAULT_WRITE_MAX_ROWS,
  DEFAULT_WRITE_MODE,
  type DefaultsConfig,
  type EnvironmentConfig,
  type ExpectConfig,
  type LimitsConfig,
  type ReadMode,
  type ResolvedWriteConfig,
  WRITE_MAX_ROWS_CEILING,
} from "./config-types.ts";

const OCTET = "(25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)";
const LOOPBACK_HOST = new RegExp(`^(localhost|127(\\.${OCTET}){3}|::1)$`, "iu");
const PASSWORD_KEY = /^(password|passwd|pwd)$/i;
const CONN_STR_KEY = /^(connection_?string|conn_?str)$/i;
const PASSWORD_PAIR = /(^|[;\s])(password|passwd|pwd)\s*=/i;
const CONN_STR_PAIR =
  /(^|;)\s*(server|data source|addr|address|network address|initial catalog|database|user id|uid|authentication)\s*=/i;
const CONN_URL = /^(jdbc:)?(sqlserver|mssql):\/\//i;

export const isLoopbackHost = (server: string): boolean =>
  LOOPBACK_HOST.test(server.split("\\")[0] ?? "");

function assertNoLiteralRecord(node: Record<string, unknown>, path: string): void {
  for (const [key, value] of Object.entries(node)) {
    const at = `${path}/${key}`;
    if (PASSWORD_KEY.test(key) && !isPlainRecord(value)) {
      throw new ConfigError(`${at}: literal password is forbidden; use { "env": "<VAR>" }`);
    }
    if (CONN_STR_KEY.test(key)) {
      throw new ConfigError(`${at}: literal connection string key is forbidden`);
    }
    assertNoLiteralSecrets(value, at);
  }
}

export function assertNoLiteralSecrets(node: unknown, path: string): void {
  if (typeof node === "string") {
    if (PASSWORD_PAIR.test(node)) {
      throw new ConfigError(`${path}: literal password is forbidden; use { "env": "<VAR>" }`);
    }
    if (CONN_STR_PAIR.test(node) || CONN_URL.test(node)) {
      throw new ConfigError(`${path}: literal connection string is forbidden`);
    }
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i += 1) {
      assertNoLiteralSecrets(node[i], `${path}/${i}`);
    }
    return;
  }
  if (isPlainRecord(node)) {
    assertNoLiteralRecord(node, path);
  }
}

export function principalKey(auth: AuthConfig): string {
  if (auth.type === "sql-login") {
    return JSON.stringify([auth.type, "env", auth.user.env]);
  }
  return JSON.stringify([
    auth.type,
    auth.clientId?.toLowerCase() ?? null,
    auth.tenantId?.toLowerCase() ?? null,
  ]);
}

const sameOrUnset = (a: string | undefined, b: string | undefined): boolean =>
  a === undefined || b === undefined || a.toLowerCase() === b.toLowerCase();

export function sharesReadPrincipal(readMode: ReadMode, entry: EnvironmentConfig): boolean {
  if (readMode !== "read-only-principal" || entry.write === undefined) {
    return false;
  }
  const a = entry.auth;
  const b = entry.write.auth;
  if (a.type === "entra-default" && b.type === "entra-default") {
    return sameOrUnset(a.clientId, b.clientId) && sameOrUnset(a.tenantId, b.tenantId);
  }
  return principalKey(a) === principalKey(b);
}

function validateTimeouts(limits: LimitsConfig, at: string, errors: string[]): void {
  const req = limits.requestTimeoutMs ?? DEFAULT_LIMITS.requestTimeoutMs;
  if (limits.lockTimeoutMs !== undefined && limits.lockTimeoutMs >= req) {
    errors.push(`${at}/lockTimeoutMs: must be below requestTimeoutMs`);
  }
  if (limits.wallClockMs !== undefined && limits.wallClockMs < req) {
    errors.push(`${at}/wallClockMs: must be at least requestTimeoutMs`);
  }
}

function validateDatabases(entry: EnvironmentConfig, at: string, errors: string[]): void {
  for (let i = 0; i < entry.databases.length; i += 1) {
    const reason = allowListItemReason(entry.databases[i] ?? "");
    if (reason !== undefined) {
      errors.push(`${at}/databases/${i}: ${reason}`);
    }
  }
  if (entry.defaultDatabase === undefined) {
    return;
  }
  const reason = allowListItemReason(entry.defaultDatabase);
  if (reason !== undefined) {
    errors.push(`${at}/defaultDatabase: ${reason}`);
  } else if (!compileAllowList(entry.databases)(entry.defaultDatabase)) {
    errors.push(`${at}/defaultDatabase: matches no item of databases`);
  }
}

function validateTlsLocal(
  entry: EnvironmentConfig,
  conn: ConnectionConfig,
  at: string,
  errors: string[],
): void {
  const local = Boolean(entry.local);
  const loopback = isLoopbackHost(entry.server);
  if (conn.trustServerCertificate && !loopback) {
    errors.push(`${at}/connection/trustServerCertificate: true is allowed only on a loopback host`);
  }
  if (conn.trustServerCertificate && conn.encrypt === "strict") {
    errors.push(`${at}/connection/trustServerCertificate: true is refused under encrypt strict`);
  }
  if (conn.encrypt === "optional" && !local) {
    errors.push(`${at}/connection/encrypt: optional is allowed only with local true`);
  }
  if (local && !loopback) {
    errors.push(`${at}/local: true is allowed only on a loopback host`);
  }
  if (local && entry.expect === undefined) {
    errors.push(`${at}/local: true requires expect`);
  }
}

function validateImpersonatedReader(
  reader: string | undefined,
  at: string,
  errors: string[],
): void {
  if (reader === undefined) {
    errors.push(`${at}/read/reader: impersonated-reader requires read.reader`);
    return;
  }
  if (/^\s|\s$/u.test(reader)) {
    errors.push(`${at}/read/reader: must not have leading or trailing whitespace`);
    return;
  }
  const unsafe = unsafeNameReason(reader);
  if (unsafe !== undefined) {
    errors.push(`${at}/read/reader: ${unsafe}`);
    return;
  }
  if (reader.trim().toLowerCase() === "dbo") {
    errors.push(`${at}/read/reader: must name a user other than dbo`);
  }
}

function validateWriteRules(
  entry: EnvironmentConfig,
  defaults: DefaultsConfig | undefined,
  readMode: ReadMode,
  at: string,
  errors: string[],
): void {
  if (entry.write === undefined) {
    return;
  }
  const mode = entry.write.mode ?? defaults?.write?.mode ?? DEFAULT_WRITE_MODE;
  if (mode === "approve" && entry.expect === undefined) {
    errors.push(`${at}/write/mode: approve requires expect`);
  }
  if (entry.local && mode === "approve" && entry.expect?.serverName === undefined) {
    errors.push(`${at}/expect/serverName: local writes require expect.serverName`);
  }
  if (sharesReadPrincipal(readMode, entry)) {
    errors.push(`${at}/write/auth: write principal must be separate from read principal`);
  }
}

function validateReadWrite(
  entry: EnvironmentConfig,
  defaults: DefaultsConfig | undefined,
  at: string,
  errors: string[],
): void {
  const readMode = entry.readMode ?? defaults?.readMode ?? "read-only-principal";
  const validate = entry.read?.validate ?? defaults?.read?.validate ?? true;
  const reader = entry.read?.reader ?? defaults?.read?.reader;
  if (!validate && !entry.local) {
    errors.push(`${at}/read/validate: false is allowed only with local true`);
  }
  if (readMode === "impersonated-reader") {
    validateImpersonatedReader(reader, at, errors);
  }
  validateWriteRules(entry, defaults, readMode, at, errors);
}

export function validateEnvironmentSemantics(
  name: string,
  entry: EnvironmentConfig,
  defaults: DefaultsConfig | undefined,
  errors: string[],
): void {
  const at = `/environments/${name}`;
  const limits = { ...defaults?.limits, ...entry.limits };
  validateDatabases(entry, at, errors);
  validateTlsLocal(entry, { ...defaults?.connection, ...entry.connection }, at, errors);
  validateReadWrite(entry, defaults, at, errors);
  validateTimeouts(limits, `${at}/limits`, errors);
  if (
    entry.write !== undefined &&
    (defaults?.write?.limits !== undefined || entry.write.limits !== undefined)
  ) {
    validateTimeouts(
      { ...limits, ...defaults?.write?.limits, ...entry.write.limits },
      `${at}/write/limits`,
      errors,
    );
  }
}

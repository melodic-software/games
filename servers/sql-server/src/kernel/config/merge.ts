import type {
  AuditFlagsConfig,
  AuthConfig,
  BreakerConfig,
  ConnectionConfig,
  DefaultsConfig,
  EnvironmentConfig,
  LimitsConfig,
  MergedReadConfig,
  ReadMode,
  RetryConfig,
  ScriptsConfig,
  ScriptsDefaultsConfig,
  SecretRef,
  WriteConfig,
  WriteDefaultsConfig,
} from "./types.ts";

export interface MergedDefaults {
  readonly limits: LimitsConfig;
  readonly readMode: ReadMode;
  readonly read: MergedReadConfig;
  readonly connection: ConnectionConfig;
  readonly retry?: RetryConfig;
  readonly breaker?: BreakerConfig;
  readonly write?: WriteConfig;
  readonly scripts?: ScriptsConfig;
  readonly acceptedClients?: readonly string[];
  readonly audit?: AuditFlagsConfig;
}

const LIMIT_KEYS = Object.freeze([
  "requestTimeoutMs",
  "wallClockMs",
  "lockTimeoutMs",
  "rowCap",
  "deadlockPriority",
  "maxDop",
  "maxGrantPercent",
  "maxQueue",
  "maxInFlight",
  "maxResultChars",
  "maxStatementChars",
] as const);

const DEFAULT_READ_MODE: ReadMode = "read-only-principal";

function pickLimits(source?: DefaultsConfig): LimitsConfig {
  if (source === undefined) {
    return {};
  }
  const picked: Record<string, unknown> = {};
  for (const key of LIMIT_KEYS) {
    if (Object.hasOwn(source, key)) {
      picked[key] = source[key];
    }
  }
  return picked as LimitsConfig;
}

const tierOf = ([key, child]: readonly string[]): "scripts" | "write" =>
  key === "scripts" || (key === "audit" && child === "scripts") ? "scripts" : "write";

export const tierDefaultReaches = (
  entry: Pick<EnvironmentConfig, "write" | "scripts">,
  path: readonly string[],
): boolean => entry[tierOf(path)] !== undefined;

function mergeOptional<T extends object>(
  fromDefaults: T | undefined,
  own: T | undefined,
): T | undefined {
  return fromDefaults === undefined && own === undefined
    ? undefined
    : ({ ...fromDefaults, ...own } as T);
}

function mergeWriteBlock(
  fromDefaults: WriteDefaultsConfig | undefined,
  own: WriteConfig | undefined,
): WriteConfig | undefined {
  if (own === undefined) {
    return undefined;
  }
  const limits = mergeOptional(fromDefaults?.limits, own.limits);
  return { ...fromDefaults, ...own, ...(limits === undefined ? {} : { limits }) };
}

function mergeScriptsBlock(
  fromDefaults: ScriptsDefaultsConfig | undefined,
  own: ScriptsConfig | undefined,
): ScriptsConfig | undefined {
  if (own === undefined) {
    return undefined;
  }
  const limits = mergeOptional(fromDefaults?.limits, own.limits);
  return { ...fromDefaults, ...own, ...(limits === undefined ? {} : { limits }) };
}

function tierAudit(
  defaults: DefaultsConfig | undefined,
  entry: EnvironmentConfig,
): AuditFlagsConfig | undefined {
  const keepText = tierDefaultReaches(entry, ["audit", "keepText"])
    ? defaults?.audit?.keepText
    : undefined;
  const scriptsKeepText = tierDefaultReaches(entry, ["audit", "scripts", "keepText"])
    ? defaults?.audit?.scripts?.keepText
    : undefined;
  const scripts =
    scriptsKeepText === undefined
      ? entry.audit?.scripts
      : { keepText: scriptsKeepText, ...entry.audit?.scripts };
  if (keepText === undefined && scripts === entry.audit?.scripts) {
    return entry.audit;
  }
  return {
    ...(keepText === undefined ? {} : { keepText }),
    ...entry.audit,
    ...(scripts === undefined ? {} : { scripts }),
  };
}

export function mergeDefaults(
  defaults: DefaultsConfig | undefined,
  entry: EnvironmentConfig,
): MergedDefaults {
  const reader = entry.read?.reader ?? defaults?.read?.reader;
  const retry = mergeOptional(defaults?.retry, entry.retry);
  const breaker = mergeOptional(defaults?.breaker, entry.breaker);
  const write = mergeWriteBlock(defaults?.write, entry.write);
  const scripts = mergeScriptsBlock(defaults?.scripts, entry.scripts);
  const acceptedClients =
    entry.acceptedClients ??
    (tierDefaultReaches(entry, ["acceptedClients"]) ? defaults?.acceptedClients : undefined);
  const audit = tierAudit(defaults, entry);
  return {
    limits: { ...pickLimits(defaults), ...defaults?.limits, ...entry.limits },
    readMode: entry.readMode ?? defaults?.readMode ?? DEFAULT_READ_MODE,
    read: {
      validate: entry.read?.validate ?? defaults?.read?.validate ?? true,
      ...(reader === undefined ? {} : { reader }),
    },
    connection: { ...defaults?.connection, ...entry.connection },
    ...(retry === undefined ? {} : { retry }),
    ...(breaker === undefined ? {} : { breaker }),
    ...(write === undefined ? {} : { write }),
    ...(scripts === undefined ? {} : { scripts }),
    ...(acceptedClients === undefined ? {} : { acceptedClients }),
    ...(audit === undefined ? {} : { audit }),
  };
}

const secretRefKey = (ref?: SecretRef): readonly (string | undefined)[] =>
  ref !== undefined && "command" in ref && Array.isArray(ref.command)
    ? ["command", ...ref.command]
    : ["env", ref !== undefined && "env" in ref ? ref.env : undefined];

export function principalKey(auth?: AuthConfig): string {
  if (auth?.type === "sql-login") {
    return JSON.stringify([auth.type, ...secretRefKey(auth.user)]);
  }
  if (auth?.type === "entra-default") {
    return JSON.stringify([
      auth.type,
      auth.clientId?.toLowerCase() ?? null,
      auth.tenantId?.toLowerCase() ?? null,
    ]);
  }
  const fallback = auth as { readonly type?: string } | undefined;
  return JSON.stringify([fallback?.type ?? null]);
}

export const samePrincipal = (a?: AuthConfig, b?: AuthConfig): boolean =>
  principalKey(a) === principalKey(b);

const sameOrUnset = (a?: string, b?: string): boolean =>
  a === undefined || b === undefined || a.toLowerCase() === b.toLowerCase();

const maySharePrincipal = (a?: AuthConfig, b?: AuthConfig): boolean =>
  a?.type === "entra-default" && b?.type === "entra-default"
    ? sameOrUnset(a.clientId, b.clientId) && sameOrUnset(a.tenantId, b.tenantId)
    : samePrincipal(a, b);

export const sharesReadPrincipal = (
  readMode: ReadMode,
  entry: { readonly auth: AuthConfig; readonly write: { readonly auth: AuthConfig } },
): boolean => readMode === DEFAULT_READ_MODE && maySharePrincipal(entry.auth, entry.write.auth);

export const separateLoginNote = (a?: AuthConfig, b?: AuthConfig): string =>
  a?.type === "entra-default" && b?.type === "entra-default"
    ? " (the rule compares references, and distinct clientIds count as distinct logins only where a managed or workload identity serves them)"
    : "";

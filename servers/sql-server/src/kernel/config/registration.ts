import { writeMustNameDatabase } from "../policy/access-decision.ts";
import { compileAllowList, resolvedDefault } from "../policy/patterns.ts";
import { mergeDefaults, separateLoginNote, sharesReadPrincipal } from "./merge.ts";
import { ConfigError } from "./model.ts";
import type {
  AuditFlagsConfig,
  BoundAudit,
  BoundScripts,
  BoundWrite,
  EnvironmentBinding,
  EnvironmentConfig,
  ProcessLimitsConfig,
  ReadMode,
  ScriptsConfig,
  SqlServerConfig,
  WriteConfig,
} from "./types.ts";

export interface BindOptions {
  readonly write?: boolean;
}

export interface BindReloadOptions extends BindOptions {
  readonly previous?: ReadonlyMap<string, EnvironmentBinding>;
  readonly closed?: ReadonlySet<string> | ReadonlyMap<string, unknown>;
}

export const processLimits = (
  config: Pick<SqlServerConfig, "limits">,
): Readonly<ProcessLimitsConfig> => Object.freeze({ ...config.limits });

function assertWriteBinding(
  environment: string,
  entry: EnvironmentConfig,
  readMode: ReadMode,
  write: boolean,
): void {
  if (!write) {
    return;
  }
  if (entry.write === undefined) {
    throw new ConfigError(
      `--write needs a write principal: environments.${environment}.write.auth is not in the config`,
    );
  }
  if (sharesReadPrincipal(readMode, { auth: entry.auth, write: entry.write })) {
    throw new ConfigError(
      `environments.${environment}.write.auth names the read principal; the write principal must be a separate login${separateLoginNote(entry.auth, entry.write.auth)}`,
    );
  }
}

const boundAudit = (audit: AuditFlagsConfig): BoundAudit =>
  Object.freeze({
    keepText: Boolean(audit.keepText),
    ...(audit.scripts === undefined
      ? {}
      : { scripts: Object.freeze({ keepText: Boolean(audit.scripts.keepText) }) }),
  });

const deepFrozen = ({ limits, ...rest }: ScriptsConfig): Readonly<BoundScripts> =>
  Object.freeze({
    ...rest,
    ...(limits === undefined ? {} : { limits: Object.freeze({ ...limits }) }),
  });

const boundWrite = ({
  auth,
  mode,
  maxRows,
  confirmAbove,
  previewTokenLifetimeMs,
  limits,
}: WriteConfig): BoundWrite => ({
  auth,
  mode,
  maxRows,
  ...(confirmAbove === undefined ? {} : { confirmAbove }),
  ...(previewTokenLifetimeMs === undefined ? {} : { previewTokenLifetimeMs }),
  ...(limits === undefined ? {} : { limits: Object.freeze({ ...limits }) }),
});

export function bindRegistration(
  config: SqlServerConfig,
  environment: string,
  { write = false }: BindOptions = {},
): Readonly<EnvironmentBinding> {
  if (!Object.hasOwn(config.environments, environment)) {
    throw new ConfigError(
      `--environment ${environment} is not in the config; it names: ${Object.keys(config.environments).join(", ")}`,
    );
  }
  const entry = config.environments[environment];
  if (entry === undefined) {
    throw new ConfigError(
      `--environment ${environment} is not in the config; it names: ${Object.keys(config.environments).join(", ")}`,
    );
  }
  const {
    limits,
    readMode,
    read,
    connection,
    retry,
    breaker,
    write: writeBlock,
    scripts,
    acceptedClients,
    audit,
  } = mergeDefaults(config.defaults, entry);
  assertWriteBinding(environment, entry, readMode, write);
  const defaultDatabase = resolvedDefault(entry);
  const roots = entry.allowedProjectRoots ?? config.allowedProjectRoots;
  return Object.freeze({
    ...(roots === undefined ? {} : { allowedProjectRoots: Object.freeze([...roots]) }),
    environment,
    server: entry.server,
    port: entry.port,
    databases: Object.freeze([...entry.databases]),
    allows: compileAllowList(entry.databases),
    ...(defaultDatabase === undefined ? {} : { defaultDatabase }),
    auth: entry.auth,
    limits: Object.freeze(limits),
    readMode,
    read: Object.freeze(read),
    local: Boolean(entry.local),
    ...(entry.expect === undefined ? {} : { expect: Object.freeze({ ...entry.expect }) }),
    connection: Object.freeze(connection),
    ...(retry === undefined ? {} : { retry: Object.freeze(retry) }),
    ...(breaker === undefined ? {} : { breaker: Object.freeze(breaker) }),
    ...(acceptedClients === undefined
      ? {}
      : { acceptedClients: Object.freeze([...acceptedClients]) }),
    ...(audit === undefined ? {} : { audit: boundAudit(audit) }),
    ...(write && writeBlock !== undefined ? { write: Object.freeze(boundWrite(writeBlock)) } : {}),
    ...(write && scripts !== undefined ? { scripts: deepFrozen(scripts) } : {}),
  });
}

export function approvalOptOutProblems(
  config: SqlServerConfig | undefined,
  environments: readonly string[],
  { write = false }: BindOptions = {},
): string[] {
  if (config === undefined) {
    return ["no valid config is in force at start"];
  }
  if (!write) {
    return ["the registration was not started with --write"];
  }
  return environments
    .filter((name) => Object.hasOwn(config.environments, name))
    .filter((name) => {
      const entry = config.environments[name];
      return (
        entry !== undefined &&
        entry.write !== undefined &&
        entry.write.mode !== "off" &&
        !entry.local
      );
    })
    .map((name) => `environment ${name} takes writes and does not declare local true`);
}

export function bindAllowList(
  config: SqlServerConfig,
  environments: readonly string[],
  { write = false }: BindOptions = {},
): Map<string, Readonly<EnvironmentBinding>> {
  return new Map(
    environments.map((name) => {
      const entry = Object.hasOwn(config.environments, name)
        ? config.environments[name]
        : undefined;
      return [name, bindRegistration(config, name, { write: write && entry?.write !== undefined })];
    }),
  );
}

const reloadSharesReadPrincipal = (
  config: SqlServerConfig,
  entry: EnvironmentConfig & { readonly write: WriteConfig },
): boolean => sharesReadPrincipal(mergeDefaults(config.defaults, entry).readMode, entry);

export function reloadProblems(
  config: SqlServerConfig,
  environments: readonly string[],
  { write = false }: BindOptions = {},
): string[] {
  if (!write) {
    return [];
  }
  return environments
    .filter((name) => {
      const entry = Object.hasOwn(config.environments, name)
        ? config.environments[name]
        : undefined;
      return (
        entry?.write !== undefined &&
        reloadSharesReadPrincipal(config, { ...entry, write: entry.write })
      );
    })
    .map(
      (name) =>
        `/environments/${name}/write/auth: names the read principal; under read-only-principal the write principal must be a separate login`,
    );
}

function keepDatabaseTargets(
  bound: Readonly<EnvironmentBinding>,
  before: EnvironmentBinding | undefined,
): Readonly<EnvironmentBinding> {
  const rest: Omit<EnvironmentBinding, "defaultDatabase"> & { defaultDatabase?: string } = {
    ...bound,
  };
  delete rest.defaultDatabase;
  const kept =
    before?.defaultDatabase !== undefined && bound.allows(before.defaultDatabase)
      ? before.defaultDatabase
      : undefined;
  const removed =
    Boolean(before?.defaultDatabaseRemoved) ||
    (before?.defaultDatabase !== undefined && kept === undefined);
  const named = before === undefined || writeMustNameDatabase(before);
  return Object.freeze({
    ...rest,
    ...(kept === undefined ? {} : { defaultDatabase: kept }),
    ...(removed ? { defaultDatabaseRemoved: true } : {}),
    ...(named && !writeMustNameDatabase(bound) ? { writeNeedsDatabase: true } : {}),
  });
}

export function bindReload(
  config: SqlServerConfig,
  environments: readonly string[],
  { write = false, previous = new Map(), closed = new Set() }: BindReloadOptions = {},
): Map<string, Readonly<EnvironmentBinding>> {
  const entries: [string, Readonly<EnvironmentBinding>][] = [];
  for (const name of environments) {
    if (!Object.hasOwn(config.environments, name) || closed.has(name)) {
      continue;
    }
    const entry = config.environments[name];
    if (entry === undefined) {
      continue;
    }
    const allowWrite =
      write &&
      entry.write !== undefined &&
      !reloadSharesReadPrincipal(config, { ...entry, write: entry.write });
    const bound = bindRegistration(config, name, { write: allowWrite });
    entries.push([name, keepDatabaseTargets(bound, previous.get(name))]);
  }
  return new Map(entries);
}

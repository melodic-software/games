import {
  type AuthConfig,
  ConfigError,
  type ConnectionConfig,
  DEFAULT_WRITE_MAX_ROWS,
  DEFAULT_WRITE_MODE,
  type EnvironmentConfig,
  type ExpectConfig,
  type LimitsConfig,
  type ReadMode,
  type ResolvedWriteConfig,
  type SqlServerConfig,
  sharesReadPrincipal,
  WRITE_MAX_ROWS_CEILING,
} from "./config.ts";
import { ToolInputError } from "./outcomes.ts";
import { compileAllowList, isPattern } from "./patterns.ts";

export interface BoundEnvironment {
  readonly environment: string;
  readonly server: string;
  readonly port?: number;
  readonly instanceName?: string;
  readonly databases: readonly string[];
  readonly allows: (name: string) => boolean;
  readonly defaultDatabase?: string;
  readonly auth: AuthConfig;
  readonly readMode: ReadMode;
  readonly read: { readonly validate: boolean; readonly reader?: string };
  readonly local: boolean;
  readonly expect?: ExpectConfig;
  readonly limits: LimitsConfig;
  readonly connection: ConnectionConfig;
  readonly write?: ResolvedWriteConfig;
  readonly acceptedClients?: readonly string[];
  readonly allowedProjectRoots?: readonly string[];
  readonly audit?: { readonly keepText: boolean };
}

const resolvedDefaultDatabase = (entry: EnvironmentConfig): string | undefined =>
  entry.defaultDatabase ?? (isPattern(entry.databases[0] ?? "") ? undefined : entry.databases[0]);

function mergeWriteBlock(
  defaults: SqlServerConfig["defaults"],
  entry: EnvironmentConfig,
  writeEnabled: boolean,
): ResolvedWriteConfig | undefined {
  if (!writeEnabled || entry.write === undefined) {
    return undefined;
  }
  const dw = defaults?.write;
  const ew = entry.write;
  const hasLimits = dw?.limits !== undefined || ew.limits !== undefined;
  const confirmAbove = ew.confirmAbove ?? dw?.confirmAbove;
  const previewTokenLifetimeMs = ew.previewTokenLifetimeMs ?? dw?.previewTokenLifetimeMs;
  return Object.freeze({
    auth: ew.auth,
    mode: ew.mode ?? dw?.mode ?? DEFAULT_WRITE_MODE,
    maxRows: ew.maxRows ?? dw?.maxRows ?? DEFAULT_WRITE_MAX_ROWS,
    ...(confirmAbove === undefined ? {} : { confirmAbove }),
    ...(previewTokenLifetimeMs === undefined ? {} : { previewTokenLifetimeMs }),
    ...(hasLimits ? { limits: { ...dw?.limits, ...ew.limits } } : {}),
  });
}

function optionalBoundFields(
  config: SqlServerConfig,
  entry: EnvironmentConfig,
  write: ResolvedWriteConfig | undefined,
): Partial<BoundEnvironment> {
  const d = config.defaults;
  const defaultDatabase = resolvedDefaultDatabase(entry);
  const roots = entry.allowedProjectRoots ?? config.allowedProjectRoots;
  const accepted =
    entry.acceptedClients ?? (entry.write === undefined ? undefined : d?.acceptedClients);
  const keepText = entry.audit?.keepText ?? d?.audit?.keepText;
  return {
    ...(entry.port === undefined ? {} : { port: entry.port }),
    ...(entry.instanceName === undefined ? {} : { instanceName: entry.instanceName }),
    ...(defaultDatabase === undefined ? {} : { defaultDatabase }),
    ...(entry.expect === undefined ? {} : { expect: Object.freeze({ ...entry.expect }) }),
    ...(write === undefined ? {} : { write }),
    ...(accepted === undefined ? {} : { acceptedClients: Object.freeze([...accepted]) }),
    ...(roots === undefined ? {} : { allowedProjectRoots: Object.freeze([...roots]) }),
    ...(keepText === undefined ? {} : { audit: Object.freeze({ keepText }) }),
  };
}

function bindEnvironment(
  config: SqlServerConfig,
  environment: string,
  options: { readonly write?: boolean | undefined } = {},
): BoundEnvironment {
  const entry = config.environments[environment];
  if (entry === undefined) {
    throw new ConfigError(
      `--environment ${environment} is not in the config; available: ${Object.keys(config.environments).join(", ")}`,
    );
  }
  const d = config.defaults;
  const readMode: ReadMode = entry.readMode ?? d?.readMode ?? "read-only-principal";
  if (options.write && entry.write !== undefined && sharesReadPrincipal(readMode, entry)) {
    throw new ConfigError(
      `environments.${environment}.write.auth must be separate under read-only-principal`,
    );
  }
  const reader = entry.read?.reader ?? d?.read?.reader;
  const write = mergeWriteBlock(d, entry, Boolean(options.write));
  return Object.freeze({
    environment,
    server: entry.server,
    databases: Object.freeze([...entry.databases]),
    allows: compileAllowList(entry.databases),
    auth: entry.auth,
    readMode,
    read: Object.freeze({
      validate: entry.read?.validate ?? d?.read?.validate ?? true,
      ...(reader === undefined ? {} : { reader }),
    }),
    local: Boolean(entry.local),
    limits: Object.freeze({ ...d?.limits, ...entry.limits }),
    connection: Object.freeze({ ...d?.connection, ...entry.connection }),
    ...optionalBoundFields(config, entry, write),
  });
}

export function bindAllowList(
  config: SqlServerConfig,
  environments: readonly string[],
  options: { readonly write?: boolean } = {},
): Map<string, BoundEnvironment> {
  return new Map(
    environments.map((name) => [name, bindEnvironment(config, name, { write: options.write })]),
  );
}

export function approvalOptOutProblems(
  config: SqlServerConfig | undefined,
  environments: readonly string[],
  options: { readonly write?: boolean } = {},
): string[] {
  if (config === undefined) {
    return ["no valid config is in force at start"];
  }
  if (!options.write) {
    return ["the registration was not started with --write"];
  }
  const problems: string[] = [];
  for (const name of environments) {
    const entry = config.environments[name];
    const mode = entry?.write?.mode ?? config.defaults?.write?.mode ?? DEFAULT_WRITE_MODE;
    if (entry === undefined || entry.write === undefined || mode === "off") {
      continue;
    }
    if (!entry.local) {
      problems.push(`environment ${name} takes writes and does not declare local true`);
    } else if (entry.expect?.serverName === undefined) {
      problems.push(`environment ${name} takes local writes without expect.serverName`);
    }
  }
  return problems;
}

const writeMustNameDatabase = (binding: BoundEnvironment): boolean =>
  binding.databases.length > 1 || binding.databases.some(isPattern);

export function resolveTarget(input: {
  readonly environments: ReadonlyMap<string, BoundEnvironment>;
  readonly environment?: string | undefined;
  readonly database?: string | undefined;
  readonly isWrite?: boolean | undefined;
}): { readonly binding: BoundEnvironment; readonly database: string } {
  const { environments, environment, database, isWrite = false } = input;
  let envName = environment;
  if (envName === undefined) {
    if (environments.size !== 1) {
      throw new ToolInputError(`environment is required (${[...environments.keys()].join(", ")})`, {
        code: "environment-required",
      });
    }
    envName = [...environments.keys()][0];
  }
  const binding = envName === undefined ? undefined : environments.get(envName);
  if (binding === undefined) {
    throw new ToolInputError(
      `environment ${String(envName)} is not in this registration's allow-list`,
      {
        code: "environment-not-allowed",
      },
    );
  }
  const db =
    database ?? (isWrite && writeMustNameDatabase(binding) ? undefined : binding.defaultDatabase);
  if (db === undefined) {
    throw new ToolInputError(`environment ${binding.environment} requires an explicit database`, {
      code: "database-required",
      environment: binding.environment,
    });
  }
  if (!binding.allows(db)) {
    throw new ToolInputError(`database ${db} is not in ${binding.environment}'s allow-list`, {
      code: "database-not-allowed",
      environment: binding.environment,
    });
  }
  return { binding, database: db };
}

export function checkWritePolicy(input: {
  readonly binding: BoundEnvironment;
  readonly writeEnabled: boolean;
  readonly expectedRows: number;
  readonly client?: string | undefined;
}): void {
  const { binding, writeEnabled, expectedRows, client } = input;
  if (!writeEnabled || binding.write === undefined || binding.write.mode !== "approve") {
    throw new ToolInputError(`writes are not enabled for ${binding.environment}`, {
      code: "write-not-opted-in",
      environment: binding.environment,
    });
  }
  const ceiling = Math.min(binding.write.maxRows, WRITE_MAX_ROWS_CEILING);
  if (!Number.isInteger(expectedRows) || expectedRows < 0 || expectedRows > ceiling) {
    throw new ToolInputError(
      `expectedRows (${expectedRows}) must be an integer between 0 and ${ceiling}`,
      {
        code: "expected-rows-above-max",
        environment: binding.environment,
      },
    );
  }
  if (
    binding.acceptedClients !== undefined &&
    (client === undefined || !binding.acceptedClients.includes(client))
  ) {
    throw new ToolInputError(
      `client ${client ?? "(unnamed)"} is not in ${binding.environment}.acceptedClients`,
      {
        code: "client-not-accepted",
        environment: binding.environment,
      },
    );
  }
}

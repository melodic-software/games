import { isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { createStdioDescriptor, type ServerDescriptor } from "@melodic-software/harness-registrar";

export const DEFAULT_SERVER_NAME = "sql-server";
export const DEFAULT_ENTRY_PATH = fileURLToPath(new URL("../../dist/index.js", import.meta.url));

export interface CreateSqlServerDescriptorOptions {
  readonly name?: string | undefined;
  readonly command?: string | undefined;
  readonly entryPath?: string | undefined;
  readonly configPath: string;
  readonly environments: readonly string[];
  readonly stateDir?: string | undefined;
  readonly projectDir?: string | undefined;
  readonly writeEnabled?: boolean | undefined;
  readonly localWriteOnly?: boolean | undefined;
  readonly approvalOptOut?: boolean | undefined;
  readonly requiresInteractiveApproval?: boolean | undefined;
  readonly emitsUserInteractionMeta?: boolean | undefined;
  readonly envNames?: readonly string[] | undefined;
  readonly env?: Readonly<Record<string, string>> | undefined;
}

export function forwardedEnvMap(
  envNames: readonly string[] | undefined,
): Record<string, string> | undefined {
  if (!Array.isArray(envNames) || envNames.length === 0) {
    return undefined;
  }
  const record: Record<string, string> = {};
  for (const name of envNames) {
    record[name] = `\${${name}}`;
  }
  return record;
}

function validateDescriptorOptions(options: CreateSqlServerDescriptorOptions): void {
  if (typeof options.configPath !== "string" || options.configPath === "") {
    throw new TypeError("configPath is required");
  }
  if (!Array.isArray(options.environments) || options.environments.length === 0) {
    throw new TypeError("environments must contain at least one environment name");
  }
  if (options.stateDir !== undefined && !isAbsolute(options.stateDir)) {
    throw new TypeError(
      `stateDir must be an absolute path; got ${JSON.stringify(options.stateDir)}`,
    );
  }
  if (options.projectDir !== undefined && !isAbsolute(options.projectDir)) {
    throw new TypeError(
      `projectDir must be an absolute path; got ${JSON.stringify(options.projectDir)}`,
    );
  }
  if (options.approvalOptOut && !options.writeEnabled) {
    throw new TypeError("approvalOptOut requires writeEnabled");
  }
}

function resolveApprovalRequirement(
  declared: boolean | undefined,
  launch: {
    readonly hasRemoteWrites: boolean;
    readonly isDefaultLaunch: boolean;
  },
): boolean | undefined {
  if (launch.hasRemoteWrites) {
    if (declared === false) {
      throw new TypeError("requiresInteractiveApproval cannot be false for remote writes");
    }
    return true;
  }
  return declared ?? (launch.isDefaultLaunch ? false : undefined);
}

function resolveInteractionMetadata(
  declared: boolean | undefined,
  launch: {
    readonly approvalOptOut: boolean;
    readonly isDefaultLaunch: boolean;
  },
): boolean | undefined {
  if (launch.approvalOptOut) {
    if (declared === true) {
      throw new TypeError("emitsUserInteractionMeta cannot be true with approvalOptOut");
    }
    return false;
  }
  return declared ?? (launch.isDefaultLaunch ? true : undefined);
}

export function createSqlServerDescriptor(
  options: CreateSqlServerDescriptorOptions,
): ServerDescriptor {
  validateDescriptorOptions(options);
  const name = options.name ?? DEFAULT_SERVER_NAME;
  const command = options.command ?? process.execPath;
  const entryPath = options.entryPath ?? DEFAULT_ENTRY_PATH;
  const writeEnabled = Boolean(options.writeEnabled);
  const localWriteOnly = Boolean(options.localWriteOnly);
  const approvalOptOut = Boolean(options.approvalOptOut);

  const launch = {
    isDefaultLaunch: command === process.execPath && entryPath === DEFAULT_ENTRY_PATH,
    hasRemoteWrites: writeEnabled && !localWriteOnly,
    approvalOptOut,
  };
  const requiresInteractiveApproval = resolveApprovalRequirement(
    options.requiresInteractiveApproval,
    launch,
  );
  const emitsUserInteractionMeta = resolveInteractionMetadata(
    options.emitsUserInteractionMeta,
    launch,
  );

  const args = [
    entryPath,
    "--config",
    resolve(options.configPath),
    ...(options.stateDir === undefined ? [] : ["--state-dir", options.stateDir]),
    ...(options.projectDir === undefined ? [] : ["--project-dir", options.projectDir]),
    ...options.environments.flatMap((environment) => ["--environment", environment]),
    ...(writeEnabled ? ["--write"] : []),
    ...(approvalOptOut ? ["--no-approval"] : []),
  ];

  const resolvedEnv = options.env ?? forwardedEnvMap(options.envNames);

  return createStdioDescriptor({
    name,
    command,
    args,
    ...(resolvedEnv === undefined ? {} : { env: resolvedEnv }),
    description: "SQL Server MCP server with read-only principal boundaries and gated writes.",
    capabilities: {
      ...(requiresInteractiveApproval === undefined ? {} : { requiresInteractiveApproval }),
      ...(emitsUserInteractionMeta === undefined ? {} : { emitsUserInteractionMeta }),
      eagerContextWarning: true,
    },
  });
}

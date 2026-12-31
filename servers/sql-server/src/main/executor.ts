import { systemClock } from "../adapters/clock/system.ts";
import { createTediousDriver, tediousDriver } from "../adapters/driver/tedious.ts";
import type { TediousModule } from "../adapters/driver/tedious-config.ts";
import { APPLY_CONFIG } from "../features/config/tools.ts";
import {
  DESCRIBE_ENVIRONMENTS,
  DISCOVERY_TOOLS,
  type DiscoveryOperations,
  discoveryOperations,
} from "../features/discovery/tools.ts";
import { READ_TOOLS, type ReadOperations, readOperations } from "../features/read/tools.ts";
import { type ScriptOperations, scriptOperations } from "../features/scripts/runner.ts";
import { SCRIPT_TOOLS } from "../features/scripts/tools.ts";
import {
  type PreviewOperations,
  previewOperations,
  WRITE_TOOLS,
  type WriteOperations,
  writeOperations,
} from "../features/write/tools.ts";
import { approvalOptOutProblems } from "../kernel/config/registration.ts";
import type { EnvironmentBinding, SqlServerConfig } from "../kernel/config/types.ts";
import { createRedactor } from "../kernel/policy/redactor.ts";
import {
  createToolRegistry,
  type ToolEntry,
  type ToolRegistry,
} from "../kernel/policy/tool-registry.ts";
import { createPoolRegistry } from "../kernel/session/pool-registry.ts";
import type {
  DriverPort,
  PoolClock,
  PoolRegistry,
  SessionRole,
} from "../kernel/session/pool-types.ts";
import { createSession, formatEvent } from "../kernel/session/session.ts";
import type { LaunchArgs } from "../mcp/launch-args.ts";
import {
  type CreateServerOptions,
  createServer as createMcpServer,
  type McpServer,
} from "../mcp/server.ts";
import {
  conforming,
  createIdentityProviders,
  createSecretProviders,
  type IdentityProviders,
} from "./secrets.ts";

export const REDACTOR = createRedactor();

const TOOL_ENTRIES: readonly ToolEntry[] = Object.freeze([
  DESCRIBE_ENVIRONMENTS,
  ...READ_TOOLS,
  ...DISCOVERY_TOOLS,
  ...WRITE_TOOLS,
  ...SCRIPT_TOOLS,
  APPLY_CONFIG,
]);

const TOOL_REGISTRY: ToolRegistry = createToolRegistry(TOOL_ENTRIES);

export function registryFor(
  launch: Pick<LaunchArgs, "approvalOptOut" | "environments" | "write">,
  config: SqlServerConfig | undefined,
  writeLine: (line: string) => void = () => {},
): ToolRegistry {
  if (!launch.approvalOptOut) {
    return TOOL_REGISTRY;
  }
  const problems = approvalOptOutProblems(config, launch.environments, { write: launch.write });
  for (const reason of problems) {
    writeLine(formatEvent({ event: "no-approval-not-valid", reason }));
  }
  return problems.length === 0
    ? createToolRegistry(TOOL_ENTRIES, { approvalOptOut: true })
    : TOOL_REGISTRY;
}

export const createServer = (
  options: Omit<CreateServerOptions, "registry"> & { readonly registry?: ToolRegistry },
): McpServer => createMcpServer({ registry: TOOL_REGISTRY, ...options });

export const fatalLine = (event: string, error: unknown): string =>
  REDACTOR.redact(formatEvent({ event, error }));

export interface TediousExecutorOptions {
  readonly driver?: TediousModule | undefined;
  readonly driverAdapter?: DriverPort | undefined;
  readonly createCredential?: ((clientId?: string, tenantId?: string) => unknown) | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly identities?: Readonly<IdentityProviders> | undefined;
  readonly maxConnections?: number | undefined;
  readonly idleTimeoutMs?: number | undefined;
  readonly registry?: PoolRegistry | undefined;
  readonly role?: SessionRole | undefined;
  readonly clock?: PoolClock | undefined;
  readonly log?: ((line: string) => void) | undefined;
}

export interface SqlExecutor
  extends ReadOperations,
    DiscoveryOperations,
    PreviewOperations,
    WriteOperations,
    ScriptOperations {
  close(): Promise<void>;
}

export function createTediousExecutor(
  registration: EnvironmentBinding,
  {
    driver,
    driverAdapter,
    createCredential,
    env = process.env,
    identities,
    maxConnections,
    idleTimeoutMs,
    registry,
    role = "read",
    clock = systemClock,
    log = () => {},
  }: TediousExecutorOptions = {},
): SqlExecutor {
  const providers =
    identities ??
    createIdentityProviders({ secrets: createSecretProviders({ env, clock }), createCredential });
  const identity = conforming("identity", providers[registration.auth.type]);
  const port = conforming(
    "driver",
    driverAdapter ?? (driver ? createTediousDriver({ load: () => driver }) : tediousDriver),
  );
  conforming("clock", clock);
  const pools =
    registry ??
    createPoolRegistry({ driver: port, clock, log: (fields) => log(formatEvent(fields)) });
  const session = createSession(registration, {
    registry: pools,
    identity,
    clock,
    role,
    log,
    maxConnections,
    idleTimeoutMs,
  });
  return {
    ...readOperations(session),
    ...discoveryOperations(session),
    ...previewOperations(session),
    ...writeOperations(session),
    ...scriptOperations(session),
    close: registry === undefined ? () => pools.close() : async () => {},
  };
}

import type { JsonlAuditSink } from "../adapters/audit/jsonl.ts";
import type { SystemClock } from "../adapters/clock/system.ts";
import {
  createFileConfigSource,
  parseConfigBytes,
  resolveProjectRoot,
  resolveStateDir,
  writeReloadState,
} from "../adapters/config/file.ts";
import type { JsonlStatsSink } from "../adapters/stats/jsonl.ts";
import { processLimits } from "../kernel/config/registration.ts";
import type { EnvironmentBinding, SqlServerConfig } from "../kernel/config/types.ts";
import { createConfigGenerations } from "../kernel/session/config-generation.ts";
import type {
  ConfigGenerations,
  ConfigSource,
  RetireNotification,
  ServedEnvironmentRecord,
} from "../kernel/session/config-generation-types.ts";
import { createPoolRegistry } from "../kernel/session/pool-registry.ts";
import type { DriverPort, PoolRegistry, SessionRole } from "../kernel/session/pool-types.ts";
import { formatEvent } from "../kernel/session/session.ts";
import type { LaunchArgs } from "../mcp/launch-args.ts";
import {
  createTediousExecutor,
  type SqlExecutor,
  type TediousExecutorOptions,
} from "./executor.ts";
import { conforming } from "./helper-dir.ts";
import type { IdentityProviders } from "./secrets.ts";
import type { SinkRegistry } from "./sinks.ts";

export interface ClosableExecutor {
  close?(): Promise<void> | void;
}

interface ServedMainEnvironment extends ServedEnvironmentRecord {
  readonly binding: EnvironmentBinding;
  readonly executor: ClosableExecutor;
  readonly writeExecutor: ClosableExecutor | undefined;
  readonly audit?: JsonlAuditSink | undefined;
}

export interface MainRuntimeInput {
  readonly launch: LaunchArgs;
  readonly configSource?: ConfigSource | undefined;
  readonly resolvedProjectDir: string;
  readonly driver: DriverPort;
  readonly clock: SystemClock;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly identities: Readonly<IdentityProviders>;
  readonly sinks: SinkRegistry;
  readonly createExecutor?:
    | ((binding: EnvironmentBinding, options: TediousExecutorOptions) => ClosableExecutor)
    | undefined;
  readonly writeLine: (line: string) => void;
}

export interface MainRuntime {
  readonly generations: ConfigGenerations<ServedMainEnvironment>;
  readonly startConfig: SqlServerConfig | undefined;
  statsRecord(fields: Readonly<Record<string, unknown>>): void;
  close(): Promise<void>;
}

const closeAll = (list: readonly (ClosableExecutor | undefined)[]): Promise<unknown[]> =>
  Promise.all(list.map((executor) => executor?.close?.()));

export function createMainRuntime({
  launch,
  configSource,
  resolvedProjectDir,
  driver,
  clock,
  env,
  identities,
  sinks,
  createExecutor,
  writeLine,
}: MainRuntimeInput): MainRuntime {
  const makeExecutor: (
    binding: EnvironmentBinding,
    options: TediousExecutorOptions,
  ) => ClosableExecutor =
    createExecutor ??
    (createTediousExecutor as (
      binding: EnvironmentBinding,
      options: TediousExecutorOptions,
    ) => SqlExecutor);

  let registry: PoolRegistry | undefined;
  let generations: ConfigGenerations<ServedMainEnvironment> | undefined;
  let executors: (ClosableExecutor | undefined)[] = [];
  let startConfig: SqlServerConfig | undefined;
  let stats: JsonlStatsSink | undefined;

  const onLoginFailure = ({
    environment,
    role,
  }: {
    readonly environment: string;
    readonly role: SessionRole;
  }): boolean => {
    const binding = generations?.peek().environments.get(environment)?.binding;
    const auth = role === "write" ? binding?.write?.auth : binding?.auth;
    return (
      auth !== undefined &&
      Boolean(identities[auth.type]?.invalidate?.(environment, auth, { role }))
    );
  };

  const serve = (
    bound: Map<string, Readonly<EnvironmentBinding>>,
    { config }: { readonly config: SqlServerConfig },
  ): Map<string, ServedMainEnvironment> => {
    registry ??= createPoolRegistry({
      driver: conforming("driver", driver),
      clock: conforming("clock", clock),
      limits: processLimits(config),
      onLoginFailure,
      log: (fields) => writeLine(formatEvent(fields)),
    });
    const options: TediousExecutorOptions = {
      registry,
      driverAdapter: driver,
      clock,
      identities,
      log: writeLine,
    };
    startConfig ??= config;
    stats = sinks.statsFor(config);
    const audit = sinks.auditFor(config);
    const served = new Map<string, ServedMainEnvironment>();
    const made: (ClosableExecutor | undefined)[] = [];
    for (const [name, binding] of bound) {
      const executor = makeExecutor(binding, { ...options, role: "read" });
      const writeExecutor = binding.write
        ? makeExecutor({ ...binding, auth: binding.write.auth }, { ...options, role: "write" })
        : undefined;
      made.push(executor, writeExecutor);
      served.set(name, {
        binding,
        executor,
        writeExecutor,
        ...(audit === undefined ? {} : { audit }),
      });
    }
    const replaced = executors;
    executors = made;
    void closeAll(replaced).catch((error: unknown) =>
      writeLine(formatEvent({ event: "executor-close-failed", error })),
    );
    return served;
  };

  const retire = ({ environment, role, auth, removed }: RetireNotification): void => {
    void registry
      ?.retire(environment, role, { replace: !removed })
      ?.catch?.((error: unknown) =>
        writeLine(formatEvent({ event: "retire-failed", environment, role, error })),
      );
    identities[auth.type]?.invalidate?.(environment, auth, { role });
  };

  const stateDir = resolveStateDir({ stateDir: launch.stateDir, env });
  generations = createConfigGenerations({
    source:
      configSource ?? createFileConfigSource(launch.configPath, { projectDir: resolvedProjectDir }),
    parse: parseConfigBytes,
    launch,
    serve,
    retire,
    clock,
    resolveRoot: resolveProjectRoot,
    log: writeLine,
    publish: stateDir === undefined ? undefined : (state) => writeReloadState(stateDir, state),
  });
  const initial = generations.peek();
  if ("failure" in initial && initial.failure !== undefined) {
    writeLine(`sql-server: ${initial.failure}`);
  }
  return {
    generations,
    startConfig,
    statsRecord: (fields) => stats?.record(fields),
    async close() {
      await closeAll(executors);
      await registry?.close();
    },
  };
}

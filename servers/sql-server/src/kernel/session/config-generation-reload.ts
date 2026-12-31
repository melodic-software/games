import { ConfigError } from "../config/model.ts";
import { bindAllowList, reloadProblems } from "../config/registration.ts";
import type { BoundAudit, EnvironmentBinding, SqlServerConfig } from "../config/types.ts";
import { type FenceResolver, resolveFences } from "../policy/project-fence.ts";
import { fileFingerprint } from "./config-fingerprint.ts";
import { firstProblem, retireRoleIfChanged } from "./config-generation-notes.ts";
import type {
  ConfigLaunch,
  ConfigSource,
  GenerationRecord,
  InvalidState,
  RetireNotification,
  ServedEnvironmentRecord,
} from "./config-generation-types.ts";
import type { SessionRole } from "./pool-types.ts";
import { formatEvent } from "./session.ts";

const ROLES: readonly SessionRole[] = Object.freeze(["read", "write"] as const);
const NO_CLOSED: ReadonlyMap<string, string> = Object.freeze(new Map<string, string>());
const encoder = new TextEncoder();

const KEEP_TEXT_FLAGS: readonly (readonly [
  string,
  (audit: BoundAudit | undefined) => boolean | undefined,
])[] = Object.freeze([
  ["keepText", (audit: BoundAudit | undefined) => audit?.keepText] as const,
  ["scripts.keepText", (audit: BoundAudit | undefined) => audit?.scripts?.keepText] as const,
]);

export function retireChanged<TServed extends ServedEnvironmentRecord>(
  previous: ReadonlyMap<string, TServed>,
  bound: ReadonlyMap<string, Readonly<EnvironmentBinding>>,
  retire: (notice: RetireNotification) => void,
): void {
  for (const [name, old] of previous) {
    const next = bound.get(name);
    for (const role of ROLES) {
      retireRoleIfChanged(name, old, next, role, retire);
    }
  }
}

export function recordTextDropped<TServed extends ServedEnvironmentRecord>(
  previous: ReadonlyMap<string, TServed>,
  served: ReadonlyMap<string, TServed>,
  configFingerprint: string,
  log: (line: string) => void,
): void {
  let written = Promise.resolve();
  for (const [environment, { binding, audit }] of served) {
    const before = previous.get(environment)?.binding.audit;
    for (const [flag, read] of KEEP_TEXT_FLAGS) {
      if (!read(before) || read(binding.audit)) {
        continue;
      }
      const notRecorded = (reason: string, error?: unknown): void =>
        log(
          formatEvent({
            event: "audit-text-dropped-not-recorded",
            environment,
            flag,
            reason,
            ...(error === undefined ? {} : { error }),
          }),
        );
      if (audit?.textDropped === undefined) {
        notRecorded("no audit directory is set");
        continue;
      }
      const recordDropped = audit.textDropped.bind(audit);
      written = written.then(() =>
        recordDropped({ environment, flag, configFingerprint }).catch((error: unknown) =>
          notRecorded("the audit sink cannot record", error),
        ),
      );
    }
  }
}

export function parseAndCheckReload(
  parse: (bytes: Uint8Array, sourceLabel: string) => SqlServerConfig,
  launch: ConfigLaunch,
  bytes: Uint8Array,
  sourceLabel: string,
): SqlServerConfig {
  const config = parse(bytes, sourceLabel);
  const problems = reloadProblems(config, launch.environments, { write: launch.write });
  if (problems.length > 0) {
    throw new ConfigError(`the config breaks a rule across its keys:\n${problems.join("\n")}`);
  }
  return config;
}

export function validateReloadCandidate(
  parse: (bytes: Uint8Array, sourceLabel: string) => SqlServerConfig,
  launch: ConfigLaunch,
  path: string,
  config: SqlServerConfig,
): string | undefined {
  try {
    parse(encoder.encode(JSON.stringify(config)), `--config ${path}`);
    return reloadProblems(config, launch.environments, { write: launch.write })[0];
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      return "the config could not be checked";
    }
    const [head, problem] = error.message.split("\n");
    return problem ?? head;
  }
}

export interface StartGenerationResult<TServed extends ServedEnvironmentRecord> {
  readonly inForce?: GenerationRecord<TServed>;
  readonly startFailure?: string;
  readonly invalid?: InvalidState;
  readonly judged?: string;
}

export function loadInitialGeneration<TServed extends ServedEnvironmentRecord>({
  source,
  parse,
  launch,
  serve,
  resolveRoot,
}: {
  readonly source: Pick<ConfigSource, "path" | "read">;
  readonly parse: (bytes: Uint8Array, sourceLabel: string) => SqlServerConfig;
  readonly launch: ConfigLaunch;
  readonly serve: (
    bound: Map<string, Readonly<EnvironmentBinding>>,
    context: { readonly config: SqlServerConfig },
  ) => Map<string, TServed>;
  readonly resolveRoot?: FenceResolver | undefined;
}): StartGenerationResult<TServed> {
  let judged: string | undefined;
  try {
    const bytes = source.read();
    judged = fileFingerprint(bytes);
    const config = parse(bytes, `--config ${source.path}`);
    const bound = bindAllowList(config, launch.environments, { write: launch.write });
    return {
      judged,
      inForce: {
        number: 1,
        config,
        fingerprint: judged,
        state: Object.freeze({
          write: launch.write,
          environments: serve(bound, { config }),
          closed: NO_CLOSED,
          fences: resolveFences(config, resolveRoot),
        }),
      },
    };
  } catch (error) {
    if (!(error instanceof ConfigError)) {
      throw error;
    }
    return {
      ...(judged === undefined ? {} : { judged }),
      startFailure: `no environment is served: the config ${source.path} is not in force: ${firstProblem(error.message)}`,
      invalid: {
        error: firstProblem(error.message),
        ...(judged === undefined ? {} : { fingerprint: judged }),
      },
    };
  }
}

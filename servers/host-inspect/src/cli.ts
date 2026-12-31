import {
  CLI_VERSION,
  CliUsageError,
  formatTargetsOutput,
  HELP_TEXT,
  type ParsedFlags,
  parseBoundedInt,
  parseCommandFlags,
  parseRepoSlugFlag,
  selectCliTargets,
} from "./core/cli-flags.ts";
import {
  type ConfigEnvPort,
  type ConfigFsPort,
  MAX_TIMEOUT_MS,
  MIN_TIMEOUT_MS,
  type ResolvedHostInspectConfig,
  type TargetConfig,
} from "./core/config-types.ts";
import { type GitWorkspacesResult, MAX_REPOS_LIMIT } from "./core/porcelain.ts";
import {
  buildTargetMetaByName,
  filterTargetResults,
  toPreflightWorkspaceProbeV1,
  WORKSPACE_PROBE_SCHEMA_VERSION,
} from "./core/preflight.ts";
import { loadHostInspectConfig } from "./node/config-loader.ts";
import { type ExecPort, nodeExecPort } from "./node/exec.ts";
import { probeGitWorkspaces } from "./node/probe-workspaces.ts";

export type {
  PreflightProbeFailure,
  PreflightProbeMapOptions,
  PreflightWorkspaceEntry,
  PreflightWorkspaceProbeResponse,
  TargetFilterMetadata,
} from "./core/preflight.ts";
export { deriveRepoSlugFromPath } from "./core/repo-slug.ts";
export { CLI_VERSION, HELP_TEXT, toPreflightWorkspaceProbeV1, WORKSPACE_PROBE_SCHEMA_VERSION };

export interface CliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export interface RunCliOptions {
  readonly config?: ResolvedHostInspectConfig | undefined;
  readonly fs?: ConfigFsPort | undefined;
  readonly env?: ConfigEnvPort | undefined;
  readonly exec?: ExecPort | undefined;
  readonly io?: CliIo | undefined;
}

const defaultIo: CliIo = {
  stdout: (text) => {
    process.stdout.write(text);
  },
  stderr: (text) => {
    process.stderr.write(text);
  },
};

async function probeTargetSafely(
  target: TargetConfig,
  options: {
    readonly exec: ExecPort;
    readonly includeClean: boolean;
    readonly maxRepos?: number | undefined;
  },
): Promise<GitWorkspacesResult> {
  const startedAt = Date.now();
  try {
    return await probeGitWorkspaces(target, options);
  } catch (error) {
    return {
      target: target.name,
      online: false,
      durationMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : String(error),
      truncated: false,
      scannedCount: 0,
      failedCount: 0,
      workspaces: [],
    };
  }
}

async function runWorkspacesCommand(
  config: ResolvedHostInspectConfig,
  flags: ParsedFlags,
  exec: ExecPort,
): Promise<string> {
  const format = flags.singles.get("format") ?? "preflight-v1";
  if (format !== "preflight-v1" && format !== "json") {
    throw new CliUsageError(`Invalid --format "${format}": expected "preflight-v1" or "json".`);
  }
  const maxRepos = parseBoundedInt(flags.singles.get("max-repos"), "max-repos", 1, MAX_REPOS_LIMIT);
  const timeoutMs = parseBoundedInt(
    flags.singles.get("timeout-ms"),
    "timeout-ms",
    MIN_TIMEOUT_MS,
    MAX_TIMEOUT_MS,
  );
  const targetName = flags.singles.get("target");
  const repoSlug = parseRepoSlugFlag(flags.singles.get("repo-slug"));
  const includeClean = flags.booleans.has("include-clean");

  const targets = selectCliTargets(config, targetName, timeoutMs);
  const targetMetaByName = buildTargetMetaByName(targets);
  const rawResults = await Promise.all(
    targets.map((target) => probeTargetSafely(target, { exec, includeClean, maxRepos })),
  );

  if (format === "json") {
    const filtered = filterTargetResults(rawResults, repoSlug, targetMetaByName);
    const results = filtered.map(({ result, omittedUnderivableCount }) => ({
      ...result,
      ...(omittedUnderivableCount > 0 ? { omittedUnderivableCount } : {}),
    }));
    return `${JSON.stringify({ probedAt: new Date().toISOString(), results }, null, 2)}\n`;
  }
  const payload = toPreflightWorkspaceProbeV1(rawResults, {
    repoSlugFilter: repoSlug,
    targetMetaByName,
    maxRepos,
  });
  return `${JSON.stringify(payload, null, 2)}\n`;
}

export async function runCli(
  argv: readonly string[],
  options: RunCliOptions = {},
): Promise<number> {
  const io = options.io ?? defaultIo;
  const first = argv[0];

  if (first === undefined || first === "-h" || first === "--help") {
    io.stdout(HELP_TEXT);
    return 0;
  }
  if (first === "-V" || first === "--version") {
    io.stdout(`${CLI_VERSION}\n`);
    return 0;
  }

  try {
    const flags = parseCommandFlags(first, argv.slice(1));
    if (flags.booleans.has("help")) {
      io.stdout(HELP_TEXT);
      return 0;
    }
    if (flags.booleans.has("version")) {
      io.stdout(`${CLI_VERSION}\n`);
      return 0;
    }

    const config =
      options.config ??
      (await loadHostInspectConfig({
        configPath: flags.singles.get("config"),
        fs: options.fs,
        env: options.env,
      }));

    if (first === "targets") {
      io.stdout(formatTargetsOutput(config));
      return 0;
    }
    const output = await runWorkspacesCommand(config, flags, options.exec ?? nodeExecPort);
    io.stdout(output);
    return 0;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`${message}\n`);
    return error instanceof CliUsageError ? 2 : 1;
  }
}

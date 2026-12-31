import type { ResolvedHostInspectConfig, TargetConfig } from "./config-types.ts";
import { DEFAULT_MAX_REPOS } from "./porcelain.ts";
import { isValidRepoSlug } from "./repo-slug.ts";

export const CLI_VERSION = "0.1.0";

export const HELP_TEXT = `host-inspect-cli ${CLI_VERSION} — Harness-agnostic read-only JSON CLI for host workspace inspection

Usage:
  host-inspect-cli <command> [options]

Global options:
  --config <path>          Explicit config file (overrides HOST_INSPECT_CONFIG)
  -V, --version            Show version
  -h, --help               Show this help text

Commands:
  targets
  workspaces     [--format preflight-v1|json] [--target <name>] [--repo-slug <owner/repo>]
                 [--include-clean] [--max-repos <n>] [--timeout-ms <ms>]

  --max-repos    Inspect up to this many repositories per target (default: ${DEFAULT_MAX_REPOS}).
                 If more exist, JSON reports truncated=true and preflight-v1 lists a failure.
`;

export interface ParsedFlags {
  readonly singles: ReadonlyMap<string, string>;
  readonly booleans: ReadonlySet<string>;
}

const BOOLEAN_FLAGS = new Set(["help", "version", "include-clean"]);
const ALLOWED_FLAGS_BY_COMMAND: Readonly<Record<string, ReadonlySet<string>>> = Object.freeze({
  targets: new Set(["config", "help", "version"]),
  workspaces: new Set([
    "config",
    "help",
    "version",
    "format",
    "target",
    "repo-slug",
    "include-clean",
    "max-repos",
    "timeout-ms",
  ]),
});

export class CliUsageError extends Error {}

function normalizeFlagName(raw: string): string {
  if (raw === "-h" || raw === "--help") {
    return "help";
  }
  if (raw === "-V" || raw === "--version") {
    return "version";
  }
  if (!raw.startsWith("--") || raw.length <= 2) {
    throw new CliUsageError(`Unknown argument "${raw}". Run with --help for usage.`);
  }
  return raw.slice(2);
}

interface FlagParseState {
  readonly command: string;
  readonly allowed: ReadonlySet<string>;
  readonly singles: Map<string, string>;
  readonly booleans: Set<string>;
}

function parseSingleFlagToken(
  args: readonly string[],
  index: number,
  state: FlagParseState,
): number {
  const token = args[index] ?? "";
  const eqIdx = token.startsWith("--") ? token.indexOf("=") : -1;
  const rawFlag = eqIdx > 0 ? token.slice(0, eqIdx) : token;
  const name = normalizeFlagName(rawFlag);
  if (!state.allowed.has(name)) {
    throw new CliUsageError(`Unknown flag "--${name}" for command "${state.command}".`);
  }
  if (BOOLEAN_FLAGS.has(name)) {
    if (eqIdx > 0) {
      throw new CliUsageError(`Flag "--${name}" does not take a value.`);
    }
    state.booleans.add(name);
    return index;
  }
  const value = eqIdx > 0 ? token.slice(eqIdx + 1) : args[index + 1];
  if (value === undefined || value.trim() === "") {
    throw new CliUsageError(`Flag "--${name}" requires a non-empty value.`);
  }
  state.singles.set(name, value);
  return eqIdx > 0 ? index : index + 1;
}

export function parseCommandFlags(command: string, args: readonly string[]): ParsedFlags {
  const allowed = ALLOWED_FLAGS_BY_COMMAND[command];
  if (allowed === undefined) {
    throw new CliUsageError(`Unknown command "${command}". Run with --help for usage.`);
  }
  const state: FlagParseState = {
    command,
    allowed,
    singles: new Map<string, string>(),
    booleans: new Set<string>(),
  };
  for (let i = 0; i < args.length; i += 1) {
    i = parseSingleFlagToken(args, i, state);
  }
  return { singles: state.singles, booleans: state.booleans };
}

export function parseBoundedInt(
  raw: string | undefined,
  flagName: string,
  min: number,
  max: number,
): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < min || parsed > max) {
    throw new CliUsageError(
      `Invalid --${flagName} "${raw}": must be an integer between ${min} and ${max}.`,
    );
  }
  return parsed;
}

export function parseRepoSlugFlag(raw: string | undefined): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const trimmed = raw.trim();
  if (!isValidRepoSlug(trimmed)) {
    throw new CliUsageError(
      `Invalid --repo-slug "${raw}": expected "<owner>/<repo>" with segments matching [A-Za-z0-9._-]+ and not starting with "-".`,
    );
  }
  return trimmed;
}

export function selectCliTargets(
  config: ResolvedHostInspectConfig,
  targetName: string | undefined,
  timeoutOverrideMs: number | undefined,
): readonly TargetConfig[] {
  const selected =
    targetName === undefined
      ? config.targets
      : config.targets.filter((item) => item.name.toLowerCase() === targetName.toLowerCase());
  if (targetName !== undefined && selected.length === 0) {
    const names = config.targets.map((item) => item.name).join(", ");
    throw new Error(`Unknown target "${targetName}". Configured targets: ${names}`);
  }
  if (timeoutOverrideMs === undefined) {
    return selected;
  }
  return selected.map((item) => ({ ...item, timeoutMs: timeoutOverrideMs }));
}

export function formatTargetsOutput(config: ResolvedHostInspectConfig): string {
  const payload = {
    source: config.source,
    ...(config.configPath === undefined ? {} : { configPath: config.configPath }),
    defaultTimeoutMs: config.defaultTimeoutMs,
    targets: config.targets.map((target) => ({
      name: target.name,
      ...(target.label === undefined ? {} : { label: target.label }),
      transport: target.transport,
      os: target.os,
      ...(target.sshHost === undefined ? {} : { sshHost: target.sshHost }),
      ...(target.wslDistro === undefined ? {} : { wslDistro: target.wslDistro }),
      ...(target.reposRoot === undefined ? {} : { reposRoot: target.reposRoot }),
      worktreeRoots: target.worktreeRoots,
      timeoutMs: target.timeoutMs,
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

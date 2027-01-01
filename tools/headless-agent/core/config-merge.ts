import {
  buildInvocation,
  buildSanitizedChildEnv,
  isSafeModelName,
  isSandboxMode,
  MAX_ARGV_PROMPT_BYTES,
  PreconditionError,
  parsePositiveInt,
} from "./invocation.ts";
import type {
  CliOverrides,
  ConfigWarning,
  EffectiveConfig,
  MergedConfigResult,
  RepoLocalConfig,
  SafeSandboxMode,
  SandboxMode,
  TrustedPolicy,
} from "./ports.ts";
import {
  ALLOWED_REPO_KEYS,
  formatUntrustedKey,
  PRIVILEGED_REPO_KEYS,
  parseUntrustedRepoConfig,
  type RepoConfigParseResult,
} from "./repo-config.ts";
import { defaultTrustedPolicy, parseTrustedPolicy } from "./trusted-policy.ts";

export {
  ALLOWED_REPO_KEYS,
  buildInvocation,
  buildSanitizedChildEnv,
  defaultTrustedPolicy,
  formatUntrustedKey,
  isSafeModelName,
  isSandboxMode,
  MAX_ARGV_PROMPT_BYTES,
  PRIVILEGED_REPO_KEYS,
  PreconditionError,
  parsePositiveInt,
  parseTrustedPolicy,
  parseUntrustedRepoConfig,
  type RepoConfigParseResult,
};

export const SANDBOX_RANK: Readonly<Record<SandboxMode, number>> = {
  "read-only": 0,
  "workspace-write": 1,
  unsandboxed: 2,
};

function resolveEffectiveSandbox(
  trusted: TrustedPolicy,
  repoSandbox: SafeSandboxMode | undefined,
  cliSandbox: SandboxMode | undefined,
  warnings: ConfigWarning[],
): SandboxMode {
  if (cliSandbox !== undefined) {
    return cliSandbox === "unsandboxed" && !trusted.allowUnsandboxed ? "read-only" : cliSandbox;
  }
  const baseSandbox: SandboxMode =
    trusted.defaultSandbox === "unsandboxed" && !trusted.allowUnsandboxed
      ? "read-only"
      : trusted.defaultSandbox;
  if (repoSandbox === undefined) {
    return baseSandbox;
  }
  if (SANDBOX_RANK[repoSandbox] > SANDBOX_RANK[baseSandbox] && !trusted.allowRepoSandboxRaise) {
    warnings.push({
      code: "blocked_sandbox_raise",
      key: "defaultSandbox",
      message: `repo config cannot raise sandbox from "${baseSandbox}" to "${repoSandbox}"; keeping "${baseSandbox}"`,
    });
    return baseSandbox;
  }
  return repoSandbox;
}

function resolveEffectiveHarness(
  trusted: TrustedPolicy,
  repoHarness: string | undefined,
  cliHarness: string | undefined,
  warnings: ConfigWarning[],
): string {
  if (cliHarness !== undefined) {
    return cliHarness;
  }
  if (repoHarness === undefined || repoHarness === trusted.defaultHarness) {
    return trusted.defaultHarness;
  }
  if (!trusted.allowRepoHarnessOverride) {
    warnings.push({
      code: "blocked_harness_override",
      key: "defaultHarness",
      message: `repo config cannot switch harness from "${trusted.defaultHarness}" to "${repoHarness}"; keeping "${trusted.defaultHarness}"`,
    });
    return trusted.defaultHarness;
  }
  return repoHarness;
}

function resolveEffectiveModel(
  trusted: TrustedPolicy,
  repo: RepoLocalConfig,
  cliModel: string | undefined,
  effectiveHarness: string,
  warnings: ConfigWarning[],
): string | undefined {
  if (cliModel !== undefined) {
    return cliModel;
  }
  if (repo.defaultModel === undefined) {
    return undefined;
  }
  const repoTargetHarness = repo.defaultHarness ?? trusted.defaultHarness;
  if (effectiveHarness !== repoTargetHarness) {
    warnings.push({
      code: "dropped_repo_model",
      key: "defaultModel",
      message: `repo config defaultModel "${repo.defaultModel}" applies to harness "${repoTargetHarness}", not "${effectiveHarness}"; ignored`,
    });
    return undefined;
  }
  return repo.defaultModel;
}

function resolveEffectiveTimeout(
  trusted: TrustedPolicy,
  repoTimeout: number | undefined,
  cliTimeout: number | undefined,
  warnings: ConfigWarning[],
): number {
  if (cliTimeout !== undefined && cliTimeout > trusted.maxTimeoutSeconds) {
    warnings.push({
      code: "clamped_timeout",
      key: "timeout",
      message: `--timeout (${cliTimeout}s) exceeds maxTimeoutSeconds (${trusted.maxTimeoutSeconds}s); clamped to ${trusted.maxTimeoutSeconds}s`,
    });
  }
  const rawTimeout = cliTimeout ?? repoTimeout ?? trusted.defaultTimeoutSeconds;
  return Math.min(Math.max(1, rawTimeout), trusted.maxTimeoutSeconds);
}

export function mergeConfigs(
  trusted: TrustedPolicy,
  repoRaw: unknown,
  cli: CliOverrides = {},
): MergedConfigResult {
  const parsedRepo = parseUntrustedRepoConfig(repoRaw, trusted.maxTimeoutSeconds);
  const warnings: ConfigWarning[] =
    cli.timeoutSeconds === undefined
      ? [...parsedRepo.warnings]
      : parsedRepo.warnings.filter(
          (w) => !(w.code === "clamped_timeout" && w.key === "defaultTimeoutSeconds"),
        );
  const harness = resolveEffectiveHarness(
    trusted,
    parsedRepo.config.defaultHarness,
    cli.harness,
    warnings,
  );
  const model = resolveEffectiveModel(trusted, parsedRepo.config, cli.model, harness, warnings);
  const timeoutSeconds = resolveEffectiveTimeout(
    trusted,
    parsedRepo.config.defaultTimeoutSeconds,
    cli.timeoutSeconds,
    warnings,
  );
  const sandbox = resolveEffectiveSandbox(
    trusted,
    parsedRepo.config.defaultSandbox,
    cli.sandbox,
    warnings,
  );
  const trustedBinary = Object.hasOwn(trusted.binaryOverrides, harness)
    ? trusted.binaryOverrides[harness]
    : undefined;
  const binaryOverride = cli.binaryPath ?? trustedBinary;
  const binaryOverrideSource =
    cli.binaryPath === undefined
      ? trustedBinary === undefined
        ? undefined
        : "trusted-config"
      : "cli";
  const effective: EffectiveConfig = {
    harness,
    ...(model === undefined ? {} : { model }),
    timeoutSeconds,
    sandbox,
    allowUnsandboxed: trusted.allowUnsandboxed,
    allowMeteredApi: trusted.allowMeteredApi || Boolean(cli.allowMeteredApi),
    maxOutputBytes: trusted.maxOutputBytes,
    ...(binaryOverride === undefined ? {} : { binaryOverride, binaryOverrideSource }),
  };
  return { effective, warnings, rejectedRepoKeys: parsedRepo.rejectedKeys };
}

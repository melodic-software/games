import { buildInvocation, isSafeModelName, isSandboxMode, parsePositiveInt } from "./invocation.ts";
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
import { defaultTrustedPolicy, parseTrustedPolicy } from "./trusted-policy.ts";

export {
  buildInvocation,
  defaultTrustedPolicy,
  isSafeModelName,
  isSandboxMode,
  parsePositiveInt,
  parseTrustedPolicy,
};

const PROVIDER_ID_RE = /^[a-z][a-z0-9-]*$/;
const SAFE_REPO_SANDBOXES: ReadonlySet<string> = new Set(["read-only", "workspace-write"]);

export const ALLOWED_REPO_KEYS: ReadonlySet<string> = new Set([
  "defaultProvider",
  "defaultModel",
  "defaultTimeoutSeconds",
  "defaultSandbox",
]);

export const PRIVILEGED_REPO_KEYS: ReadonlySet<string> = new Set([
  "binaryPath",
  "binaryOverrides",
  "unsandboxed",
  "allowUnsandboxed",
  "allowMeteredApi",
  "extraArgs",
  "env",
  "envOverrides",
  "shell",
  "command",
  "__proto__",
  "constructor",
  "prototype",
]);

export interface RepoConfigParseResult {
  readonly config: RepoLocalConfig;
  readonly warnings: readonly ConfigWarning[];
  readonly rejectedKeys: readonly string[];
}

interface MutableRepoConfig {
  defaultProvider?: string;
  defaultModel?: string;
  defaultTimeoutSeconds?: number;
  defaultSandbox?: SafeSandboxMode;
}

function applyRepoField(
  key: string,
  value: unknown,
  maxTimeoutSeconds: number,
  target: MutableRepoConfig,
  warnings: ConfigWarning[],
): boolean {
  if (key === "defaultProvider" && typeof value === "string" && PROVIDER_ID_RE.test(value)) {
    target.defaultProvider = value;
    return true;
  }
  if (key === "defaultModel" && typeof value === "string" && isSafeModelName(value)) {
    target.defaultModel = value;
    return true;
  }
  if (
    key === "defaultTimeoutSeconds" &&
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1
  ) {
    target.defaultTimeoutSeconds = Math.min(value, maxTimeoutSeconds);
    return true;
  }
  if (key === "defaultSandbox" && typeof value === "string" && SAFE_REPO_SANDBOXES.has(value)) {
    target.defaultSandbox = value as SafeSandboxMode;
    return true;
  }
  const blockedUnsandboxed = key === "defaultSandbox" && value === "unsandboxed";
  warnings.push({
    code: blockedUnsandboxed ? "blocked_unsandboxed" : "invalid_repo_value",
    key,
    message: blockedUnsandboxed
      ? "repo config cannot select unsandboxed mode; blocked"
      : `repo config ${key} failed validation; ignored`,
  });
  return false;
}

export function parseUntrustedRepoConfig(
  raw: unknown,
  maxTimeoutSeconds = 3600,
): RepoConfigParseResult {
  if (raw === undefined || raw === null) {
    return { config: {}, warnings: [], rejectedKeys: [] };
  }
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return {
      config: {},
      warnings: [
        {
          code: "invalid_repo_value",
          key: "<root>",
          message: "repo config must be a JSON record; ignored",
        },
      ],
      rejectedKeys: ["<root>"],
    };
  }
  const doc = raw as Record<string, unknown>;
  const warnings: ConfigWarning[] = [];
  const rejectedKeys: string[] = [];
  const safe: MutableRepoConfig = {};
  for (const key of Object.getOwnPropertyNames(doc)) {
    if (PRIVILEGED_REPO_KEYS.has(key) || !ALLOWED_REPO_KEYS.has(key)) {
      rejectedKeys.push(key);
      warnings.push({
        code: "blocked_privileged_key",
        key,
        message: `repo config key "${key}" is blocked by trust boundary`,
      });
      continue;
    }
    if (!applyRepoField(key, doc[key], maxTimeoutSeconds, safe, warnings)) {
      rejectedKeys.push(key);
    }
  }
  return { config: safe, warnings, rejectedKeys };
}

export function mergeConfigs(
  trusted: TrustedPolicy,
  repoRaw: unknown,
  cli: CliOverrides = {},
): MergedConfigResult {
  const parsedRepo = parseUntrustedRepoConfig(repoRaw, trusted.maxTimeoutSeconds);
  const provider = cli.provider ?? parsedRepo.config.defaultProvider ?? trusted.defaultProvider;
  const model = cli.model ?? parsedRepo.config.defaultModel;
  const rawTimeout =
    cli.timeoutSeconds ?? parsedRepo.config.defaultTimeoutSeconds ?? trusted.defaultTimeoutSeconds;
  const timeoutSeconds = Math.min(Math.max(1, rawTimeout), trusted.maxTimeoutSeconds);
  const requestedSandbox =
    cli.sandbox ?? parsedRepo.config.defaultSandbox ?? trusted.defaultSandbox;
  const sandbox: SandboxMode =
    requestedSandbox === "unsandboxed" && !trusted.allowUnsandboxed
      ? "read-only"
      : requestedSandbox;
  const trustedBinary = Object.hasOwn(trusted.binaryOverrides, provider)
    ? trusted.binaryOverrides[provider]
    : undefined;
  const binaryOverride = cli.binaryPath ?? trustedBinary;
  let binaryOverrideSource: "cli" | "trusted-config" | undefined;
  if (cli.binaryPath !== undefined) {
    binaryOverrideSource = "cli";
  } else if (trustedBinary !== undefined) {
    binaryOverrideSource = "trusted-config";
  }
  const effective: EffectiveConfig = {
    provider,
    ...(model === undefined ? {} : { model }),
    timeoutSeconds,
    sandbox,
    allowUnsandboxed: trusted.allowUnsandboxed,
    allowMeteredApi: trusted.allowMeteredApi || Boolean(cli.allowMeteredApi),
    maxOutputBytes: trusted.maxOutputBytes,
    ...(binaryOverride === undefined ? {} : { binaryOverride, binaryOverrideSource }),
  };
  return { effective, warnings: parsedRepo.warnings, rejectedRepoKeys: parsedRepo.rejectedKeys };
}

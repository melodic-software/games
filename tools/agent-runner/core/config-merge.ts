import {
  buildInvocation,
  buildSanitizedChildEnv,
  isSafeModelName,
  isSandboxMode,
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
import { defaultTrustedPolicy, parseTrustedPolicy } from "./trusted-policy.ts";

export {
  buildInvocation,
  buildSanitizedChildEnv,
  defaultTrustedPolicy,
  isSafeModelName,
  isSandboxMode,
  PreconditionError,
  parsePositiveInt,
  parseTrustedPolicy,
};

const PROVIDER_ID_RE = /^[a-z][a-z0-9-]*$/;
const SAFE_REPO_SANDBOXES: ReadonlySet<string> = new Set(["read-only", "workspace-write"]);
const MAX_DISPLAY_KEY_LENGTH = 80;

export const SANDBOX_RANK: Readonly<Record<SandboxMode, number>> = {
  "read-only": 0,
  "workspace-write": 1,
  unsandboxed: 2,
};

function escapeControlChars(text: string): string {
  let result = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (code <= 0x1f || (code >= 0x7f && code <= 0x9f)) {
      result += `\\u${code.toString(16).padStart(4, "0")}`;
    } else {
      result += text[i];
    }
  }
  return result;
}

export function formatUntrustedKey(key: string): string {
  const escaped = escapeControlChars(JSON.stringify(key));
  if (escaped.length <= MAX_DISPLAY_KEY_LENGTH) {
    return escaped;
  }
  return `${escaped.slice(0, MAX_DISPLAY_KEY_LENGTH - 4)}..."`;
}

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
        message: `repo config key ${formatUntrustedKey(key)} is blocked by trust boundary`,
      });
      continue;
    }
    if (!applyRepoField(key, doc[key], maxTimeoutSeconds, safe, warnings)) {
      rejectedKeys.push(key);
    }
  }
  return { config: safe, warnings, rejectedKeys };
}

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

function resolveEffectiveProvider(
  trusted: TrustedPolicy,
  repoProvider: string | undefined,
  cliProvider: string | undefined,
  warnings: ConfigWarning[],
): string {
  if (cliProvider !== undefined) {
    return cliProvider;
  }
  if (repoProvider === undefined || repoProvider === trusted.defaultProvider) {
    return trusted.defaultProvider;
  }
  if (!trusted.allowRepoProviderOverride) {
    warnings.push({
      code: "blocked_provider_override",
      key: "defaultProvider",
      message: `repo config cannot switch provider from "${trusted.defaultProvider}" to "${repoProvider}"; keeping "${trusted.defaultProvider}"`,
    });
    return trusted.defaultProvider;
  }
  return repoProvider;
}

export function mergeConfigs(
  trusted: TrustedPolicy,
  repoRaw: unknown,
  cli: CliOverrides = {},
): MergedConfigResult {
  const parsedRepo = parseUntrustedRepoConfig(repoRaw, trusted.maxTimeoutSeconds);
  const warnings: ConfigWarning[] = [...parsedRepo.warnings];
  const provider = resolveEffectiveProvider(
    trusted,
    parsedRepo.config.defaultProvider,
    cli.provider,
    warnings,
  );
  const model = cli.model ?? parsedRepo.config.defaultModel;
  const rawTimeout =
    cli.timeoutSeconds ?? parsedRepo.config.defaultTimeoutSeconds ?? trusted.defaultTimeoutSeconds;
  const timeoutSeconds = Math.min(Math.max(1, rawTimeout), trusted.maxTimeoutSeconds);
  const sandbox = resolveEffectiveSandbox(
    trusted,
    parsedRepo.config.defaultSandbox,
    cli.sandbox,
    warnings,
  );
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
  return { effective, warnings, rejectedRepoKeys: parsedRepo.rejectedKeys };
}

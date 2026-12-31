import { isSafeModelName } from "./invocation.ts";
import type { ConfigWarning, RepoLocalConfig, SafeSandboxMode } from "./ports.ts";

const HARNESS_ID_RE = /^[a-z][a-z0-9-]*$/;
const SAFE_REPO_SANDBOXES: ReadonlySet<string> = new Set(["read-only", "workspace-write"]);
const MAX_DISPLAY_KEY_LENGTH = 80;

export const ALLOWED_REPO_KEYS: ReadonlySet<string> = new Set([
  "defaultHarness",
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
  defaultHarness?: string;
  defaultModel?: string;
  defaultTimeoutSeconds?: number;
  defaultSandbox?: SafeSandboxMode;
}

export function escapeControlChars(
  text: string,
  options: { readonly preserveWhitespace?: boolean } = {},
): string {
  const preserveWhitespace = options.preserveWhitespace ?? false;
  let result = "";
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    if (preserveWhitespace && (code === 0x09 || code === 0x0a)) {
      result += text[i];
      continue;
    }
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

function applyRepoField(
  key: string,
  value: unknown,
  maxTimeoutSeconds: number,
  target: MutableRepoConfig,
  warnings: ConfigWarning[],
): boolean {
  if (key === "defaultHarness" && typeof value === "string" && HARNESS_ID_RE.test(value)) {
    target.defaultHarness = value;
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
    if (value > maxTimeoutSeconds) {
      warnings.push({
        code: "clamped_timeout",
        key: "defaultTimeoutSeconds",
        message: `repo config defaultTimeoutSeconds (${value}s) exceeds maxTimeoutSeconds (${maxTimeoutSeconds}s); clamped to ${maxTimeoutSeconds}s`,
      });
    }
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

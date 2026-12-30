import {
  hasControlChar,
  isSandboxMode,
  PreconditionError,
  requirePlainRecord,
} from "./invocation.ts";
import type { TrustedPolicy } from "./ports.ts";

const PROVIDER_ID_RE = /^[a-z][a-z0-9-]*$/;
const DEFAULT_TIMEOUT_SECONDS = 900;
const DEFAULT_MAX_TIMEOUT_SECONDS = 3_600;
const DEFAULT_MAX_OUTPUT_BYTES = 16_777_216;
const MAX_ALLOWED_TIMEOUT_SECONDS = 86_400;
const MIN_OUTPUT_BYTES = 1_024;
const MAX_ALLOWED_OUTPUT_BYTES = 134_217_728;

const ALLOWED_TRUSTED_KEYS: ReadonlySet<string> = new Set([
  "format",
  "version",
  "defaultProvider",
  "defaultTimeoutSeconds",
  "maxTimeoutSeconds",
  "defaultSandbox",
  "allowUnsandboxed",
  "allowMeteredApi",
  "allowRepoSandboxRaise",
  "allowRepoProviderOverride",
  "maxOutputBytes",
  "binaryOverrides",
]);

export const defaultTrustedPolicy = (): TrustedPolicy => ({
  format: "agent-runner-policy",
  version: 1,
  defaultProvider: "codex",
  defaultTimeoutSeconds: DEFAULT_TIMEOUT_SECONDS,
  maxTimeoutSeconds: DEFAULT_MAX_TIMEOUT_SECONDS,
  defaultSandbox: "read-only",
  allowUnsandboxed: false,
  allowMeteredApi: false,
  allowRepoSandboxRaise: false,
  allowRepoProviderOverride: false,
  maxOutputBytes: DEFAULT_MAX_OUTPUT_BYTES,
  binaryOverrides: Object.create(null) as Readonly<Record<string, string>>,
});

function readInt(
  value: unknown,
  fallback: number,
  bounds: readonly [number, number],
  label: string,
): number {
  const actual = value === undefined ? fallback : value;
  if (
    typeof actual !== "number" ||
    !Number.isInteger(actual) ||
    actual < bounds[0] ||
    actual > bounds[1]
  ) {
    throw new PreconditionError(`${label} must be an integer in [${bounds[0]}, ${bounds[1]}]`);
  }
  return actual;
}

function readBool(value: unknown, fallback: boolean, label: string): boolean {
  const actual = value === undefined ? fallback : value;
  if (typeof actual !== "boolean") {
    throw new PreconditionError(`${label} must be a boolean`);
  }
  return actual;
}

function parseBinaryOverrides(raw: unknown): Readonly<Record<string, string>> {
  if (raw === undefined) {
    return Object.create(null) as Readonly<Record<string, string>>;
  }
  const map = requirePlainRecord(raw, "binaryOverrides");
  const clean: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const key of Object.getOwnPropertyNames(map)) {
    const target = map[key];
    if (!PROVIDER_ID_RE.test(key)) {
      throw new PreconditionError(`binaryOverrides key "${key}" is invalid`);
    }
    if (typeof target !== "string" || target.trim().length === 0 || hasControlChar(target)) {
      throw new PreconditionError(`binaryOverrides.${key} must be a non-empty printable path`);
    }
    clean[key] = target;
  }
  return clean;
}

function readTrustedProvider(doc: Record<string, unknown>, fallback: string): string {
  for (const key of Object.getOwnPropertyNames(doc)) {
    if (!ALLOWED_TRUSTED_KEYS.has(key)) {
      throw new PreconditionError(`unknown trusted policy key "${key}"`);
    }
  }
  if (doc.format !== undefined && doc.format !== "agent-runner-policy") {
    throw new PreconditionError('policy format must be "agent-runner-policy"');
  }
  if (doc.version !== undefined && doc.version !== 1) {
    throw new PreconditionError("policy version must be 1");
  }
  const chosen = doc.defaultProvider === undefined ? fallback : doc.defaultProvider;
  if (typeof chosen !== "string" || !PROVIDER_ID_RE.test(chosen)) {
    throw new PreconditionError(`defaultProvider "${String(chosen)}" is invalid`);
  }
  return chosen;
}

export function parseTrustedPolicy(raw: unknown): TrustedPolicy {
  const doc = requirePlainRecord(raw, "agent-runner policy");
  const base = defaultTrustedPolicy();
  const defaultProvider = readTrustedProvider(doc, base.defaultProvider);
  const maxTimeoutSeconds = readInt(
    doc.maxTimeoutSeconds,
    base.maxTimeoutSeconds,
    [1, MAX_ALLOWED_TIMEOUT_SECONDS],
    "maxTimeoutSeconds",
  );
  const defaultTimeoutSeconds = readInt(
    doc.defaultTimeoutSeconds,
    Math.min(base.defaultTimeoutSeconds, maxTimeoutSeconds),
    [1, maxTimeoutSeconds],
    "defaultTimeoutSeconds",
  );
  const rawSandbox = doc.defaultSandbox === undefined ? base.defaultSandbox : doc.defaultSandbox;
  if (typeof rawSandbox !== "string" || !isSandboxMode(rawSandbox)) {
    throw new PreconditionError(`defaultSandbox "${String(rawSandbox)}" is invalid`);
  }
  const defaultSandbox = rawSandbox;
  const allowUnsandboxed = readBool(
    doc.allowUnsandboxed,
    base.allowUnsandboxed,
    "allowUnsandboxed",
  );
  if (defaultSandbox === "unsandboxed" && !allowUnsandboxed) {
    throw new PreconditionError(
      "defaultSandbox cannot be unsandboxed when allowUnsandboxed is false",
    );
  }
  return {
    format: "agent-runner-policy",
    version: 1,
    defaultProvider,
    defaultTimeoutSeconds,
    maxTimeoutSeconds,
    defaultSandbox,
    allowUnsandboxed,
    allowMeteredApi: readBool(doc.allowMeteredApi, base.allowMeteredApi, "allowMeteredApi"),
    allowRepoSandboxRaise: readBool(
      doc.allowRepoSandboxRaise,
      base.allowRepoSandboxRaise,
      "allowRepoSandboxRaise",
    ),
    allowRepoProviderOverride: readBool(
      doc.allowRepoProviderOverride,
      base.allowRepoProviderOverride,
      "allowRepoProviderOverride",
    ),
    maxOutputBytes: readInt(
      doc.maxOutputBytes,
      base.maxOutputBytes,
      [MIN_OUTPUT_BYTES, MAX_ALLOWED_OUTPUT_BYTES],
      "maxOutputBytes",
    ),
    binaryOverrides: parseBinaryOverrides(doc.binaryOverrides),
  };
}

import antigravityJson from "./harnesses/antigravity.json" with { type: "json" };
import claudeJson from "./harnesses/claude.json" with { type: "json" };
import codexJson from "./harnesses/codex.json" with { type: "json" };
import geminiJson from "./harnesses/gemini.json" with { type: "json" };
import { hasControlChar, requirePlainRecord } from "./invocation.ts";
import type {
  HarnessCatalogPort,
  HarnessDescriptor,
  IsolationSettingsFile,
  PromptDelivery,
  SandboxFlagMap,
  StreamFormat,
} from "./ports.ts";

export const BUILTIN_HARNESS_IDS = ["codex", "gemini", "claude", "antigravity"] as const;

const HARNESS_ID_RE = /^[a-z][a-z0-9-]*$/;
const BARE_BINARY_RE = /^[A-Za-z0-9._-]+$/;
const ENV_VAR_RE = /^[A-Z][A-Z0-9_]*$/;
const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const DELIVERIES: ReadonlySet<string> = new Set(["stdin", "arg-after-double-dash", "flag"]);
const FORMATS: ReadonlySet<string> = new Set(["jsonl", "text"]);

const ALLOWED_DESCRIPTOR_KEYS: ReadonlySet<string> = new Set([
  "format",
  "version",
  "id",
  "binary",
  "displayName",
  "installHint",
  "minVersion",
  "versionArgs",
  "headlessArgs",
  "modelFlag",
  "sandboxFlags",
  "promptDelivery",
  "promptFlag",
  "stdinArg",
  "streamFormat",
  "streamArgs",
  "streamProbeArgs",
  "streamProbeToken",
  "subscriptionAuthEnvVars",
  "meteredApiEnvVars",
  "isolationSettingsFile",
  "workspaceIsolationUnverified",
  "authModeDescription",
]);

function requireText(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || hasControlChar(value)) {
    throw new Error(`${label} must be a non-empty printable string`);
  }
  return value;
}

function requireStringList(
  value: unknown,
  label: string,
  options: {
    readonly minItems?: number;
    readonly nonEmptyItems?: boolean;
  } = {},
): readonly string[] {
  const minItems = options.minItems ?? 0;
  if (!Array.isArray(value) || value.length < minItems) {
    throw new Error(`${label} must be an array with at least ${minItems} string(s)`);
  }
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || hasControlChar(entry)) {
      throw new Error(`${label} must contain only printable strings`);
    }
    if (options.nonEmptyItems && entry.length === 0) {
      throw new Error(`${label} must contain only non-empty strings`);
    }
    items.push(entry);
  }
  return items;
}

function parseSandboxFlags(raw: unknown): SandboxFlagMap {
  const map = requirePlainRecord(raw, "sandboxFlags");
  for (const key of Object.getOwnPropertyNames(map)) {
    if (key !== "read-only" && key !== "workspace-write" && key !== "unsandboxed") {
      throw new Error(`sandboxFlags contains unknown mode "${key}"`);
    }
  }
  return {
    "read-only": requireStringList(map["read-only"], "sandboxFlags.read-only"),
    "workspace-write": requireStringList(map["workspace-write"], "sandboxFlags.workspace-write"),
    unsandboxed: requireStringList(map.unsandboxed, "sandboxFlags.unsandboxed"),
  };
}

function parseEnvVarList(raw: unknown, label: string): readonly string[] {
  const vars = requireStringList(raw, label);
  for (const name of vars) {
    if (!ENV_VAR_RE.test(name)) {
      throw new Error(`${label} contains invalid variable name "${name}"`);
    }
  }
  return vars;
}

function parseIsolationSettingsFile(raw: unknown): IsolationSettingsFile | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const doc = requirePlainRecord(raw, "isolationSettingsFile");
  for (const key of Object.getOwnPropertyNames(doc)) {
    if (key !== "envVar" && key !== "content") {
      throw new Error(`isolationSettingsFile contains unknown key "${key}"`);
    }
  }
  const envVar = requireText(doc.envVar, "isolationSettingsFile.envVar");
  if (!ENV_VAR_RE.test(envVar)) {
    throw new Error(`isolationSettingsFile.envVar "${envVar}" is invalid`);
  }
  const content = requirePlainRecord(doc.content, "isolationSettingsFile.content");
  return { envVar, content };
}

function parseOptionalBoolean(value: unknown, label: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "boolean") {
    throw new Error(`${label} must be a boolean`);
  }
  return value;
}

function parseOptionalText(value: unknown, label: string): string | undefined {
  return value === undefined ? undefined : requireText(value, label);
}

function validateIdentityFields(doc: Record<string, unknown>): {
  readonly id: string;
  readonly binary: string;
  readonly installHint: string;
  readonly minVersion?: string | undefined;
} {
  for (const key of Object.getOwnPropertyNames(doc)) {
    if (!ALLOWED_DESCRIPTOR_KEYS.has(key)) {
      throw new Error(`harness descriptor contains unknown key "${key}"`);
    }
  }
  if (doc.format !== "harness" || doc.version !== 1) {
    throw new Error('harness descriptor requires format="harness" and version=1');
  }
  const id = requireText(doc.id, "id");
  if (!HARNESS_ID_RE.test(id)) {
    throw new Error(`id "${id}" must match ${HARNESS_ID_RE.source}`);
  }
  const binary = requireText(doc.binary, "binary");
  if (!BARE_BINARY_RE.test(binary) || binary === "." || binary === "..") {
    throw new Error(`binary "${binary}" must be a bare executable name`);
  }
  const installHint = requireText(doc.installHint, "installHint");
  if (!installHint.startsWith("Install: ") || installHint.slice("Install: ".length).trim() === "") {
    throw new Error('installHint must start with "Install: " followed by non-empty instructions');
  }
  const minVersion = parseOptionalText(doc.minVersion, "minVersion");
  if (minVersion !== undefined && !SEMVER_RE.test(minVersion)) {
    throw new Error(`minVersion "${minVersion}" must be a major.minor.patch semver string`);
  }
  return {
    id,
    binary,
    installHint,
    ...(minVersion === undefined ? {} : { minVersion }),
  };
}

export function parseHarnessDescriptor(raw: unknown): HarnessDescriptor {
  const doc = requirePlainRecord(raw, "harness descriptor");
  const identity = validateIdentityFields(doc);
  const promptDelivery = requireText(doc.promptDelivery, "promptDelivery");
  if (!DELIVERIES.has(promptDelivery)) {
    throw new Error(`promptDelivery "${promptDelivery}" is unsupported`);
  }
  const promptFlag = parseOptionalText(doc.promptFlag, "promptFlag");
  if (promptDelivery === "flag" && promptFlag === undefined) {
    throw new Error('promptFlag is required when promptDelivery is "flag"');
  }
  const streamFormat = requireText(doc.streamFormat, "streamFormat");
  if (!FORMATS.has(streamFormat)) {
    throw new Error(`streamFormat "${streamFormat}" is unsupported`);
  }
  const streamProbeArgs =
    doc.streamProbeArgs === undefined
      ? undefined
      : requireStringList(doc.streamProbeArgs, "streamProbeArgs", {
          minItems: 1,
          nonEmptyItems: true,
        });
  const isolationSettingsFile = parseIsolationSettingsFile(doc.isolationSettingsFile);
  const workspaceIsolationUnverified = parseOptionalBoolean(
    doc.workspaceIsolationUnverified,
    "workspaceIsolationUnverified",
  );

  return {
    format: "harness",
    version: 1,
    id: identity.id,
    binary: identity.binary,
    displayName: requireText(doc.displayName, "displayName"),
    installHint: identity.installHint,
    ...(identity.minVersion === undefined ? {} : { minVersion: identity.minVersion }),
    versionArgs: requireStringList(doc.versionArgs, "versionArgs", {
      minItems: 1,
      nonEmptyItems: true,
    }),
    headlessArgs: requireStringList(doc.headlessArgs, "headlessArgs"),
    modelFlag: requireText(doc.modelFlag, "modelFlag"),
    sandboxFlags: parseSandboxFlags(doc.sandboxFlags),
    promptDelivery: promptDelivery as PromptDelivery,
    ...(promptFlag === undefined ? {} : { promptFlag }),
    ...(doc.stdinArg === undefined ? {} : { stdinArg: requireText(doc.stdinArg, "stdinArg") }),
    streamFormat: streamFormat as StreamFormat,
    streamArgs: requireStringList(doc.streamArgs, "streamArgs"),
    ...(streamProbeArgs === undefined ? {} : { streamProbeArgs }),
    ...(doc.streamProbeToken === undefined
      ? {}
      : {
          streamProbeToken: requireText(doc.streamProbeToken, "streamProbeToken"),
        }),
    subscriptionAuthEnvVars: parseEnvVarList(
      doc.subscriptionAuthEnvVars,
      "subscriptionAuthEnvVars",
    ),
    meteredApiEnvVars: parseEnvVarList(doc.meteredApiEnvVars, "meteredApiEnvVars"),
    ...(isolationSettingsFile === undefined ? {} : { isolationSettingsFile }),
    ...(workspaceIsolationUnverified === undefined ? {} : { workspaceIsolationUnverified }),
    authModeDescription: requireText(doc.authModeDescription, "authModeDescription"),
  };
}

const BUILTIN_RAW: readonly unknown[] = [codexJson, geminiJson, claudeJson, antigravityJson];

export function createBuiltinCatalog(
  extraDescriptors: readonly HarnessDescriptor[] = [],
): HarnessCatalogPort {
  const byId = new Map<string, HarnessDescriptor>();
  for (const raw of BUILTIN_RAW) {
    const parsed = parseHarnessDescriptor(raw);
    byId.set(parsed.id, parsed);
  }
  for (const custom of extraDescriptors) {
    const validated = parseHarnessDescriptor(custom);
    byId.set(validated.id, validated);
  }
  const ordered = [...byId.values()];
  return {
    list: () => ordered,
    get: (id) => byId.get(id),
  };
}

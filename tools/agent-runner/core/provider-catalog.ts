import { hasControlChar, requirePlainRecord } from "./invocation.ts";
import type {
  PromptDelivery,
  ProviderCatalogPort,
  ProviderDescriptor,
  SandboxFlagMap,
  StreamFormat,
} from "./ports.ts";
import antigravityJson from "./providers/antigravity.json" with { type: "json" };
import claudeJson from "./providers/claude.json" with { type: "json" };
import codexJson from "./providers/codex.json" with { type: "json" };
import geminiJson from "./providers/gemini.json" with { type: "json" };

export const BUILTIN_PROVIDER_IDS = ["codex", "gemini", "claude", "antigravity"] as const;

const PROVIDER_ID_RE = /^[a-z][a-z0-9-]*$/;
const BARE_BINARY_RE = /^[A-Za-z0-9._-]+$/;
const ENV_VAR_RE = /^[A-Z][A-Z0-9_]*$/;
const DELIVERIES: ReadonlySet<string> = new Set(["stdin", "arg-after-double-dash", "flag"]);
const FORMATS: ReadonlySet<string> = new Set(["jsonl", "text"]);

function requireText(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0 || hasControlChar(value)) {
    throw new Error(`${label} must be a non-empty printable string`);
  }
  return value;
}

function requireStringList(value: unknown, label: string, minItems = 0): readonly string[] {
  if (!Array.isArray(value) || value.length < minItems) {
    throw new Error(`${label} must be an array with at least ${minItems} string(s)`);
  }
  const items: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || hasControlChar(entry)) {
      throw new Error(`${label} must contain only printable strings`);
    }
    items.push(entry);
  }
  return items;
}

function parseSandboxFlags(raw: unknown): SandboxFlagMap {
  const map = requirePlainRecord(raw, "sandboxFlags");
  return {
    "read-only": requireStringList(map["read-only"], "sandboxFlags.read-only"),
    "workspace-write": requireStringList(map["workspace-write"], "sandboxFlags.workspace-write"),
    unsandboxed: requireStringList(map.unsandboxed, "sandboxFlags.unsandboxed"),
  };
}

function parseMeteredEnvVars(raw: unknown): readonly string[] {
  const vars = requireStringList(raw, "meteredApiEnvVars");
  for (const name of vars) {
    if (!ENV_VAR_RE.test(name)) {
      throw new Error(`meteredApiEnvVars contains invalid variable name "${name}"`);
    }
  }
  return vars;
}

function parseOptionalText(value: unknown, label: string): string | undefined {
  return value === undefined ? undefined : requireText(value, label);
}

export function parseProviderDescriptor(raw: unknown): ProviderDescriptor {
  const doc = requirePlainRecord(raw, "provider descriptor");
  if (doc.format !== "provider" || doc.version !== 1) {
    throw new Error('provider descriptor requires format="provider" and version=1');
  }
  const id = requireText(doc.id, "id");
  if (!PROVIDER_ID_RE.test(id)) {
    throw new Error(`id "${id}" must match ${PROVIDER_ID_RE.source}`);
  }
  const binary = requireText(doc.binary, "binary");
  if (!BARE_BINARY_RE.test(binary) || binary === "." || binary === "..") {
    throw new Error(`binary "${binary}" must be a bare executable name`);
  }
  const installHint = requireText(doc.installHint, "installHint");
  if (!installHint.startsWith("Install: ")) {
    throw new Error('installHint must start with "Install: "');
  }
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
      : requireStringList(doc.streamProbeArgs, "streamProbeArgs", 1);

  return {
    format: "provider",
    version: 1,
    id,
    binary,
    displayName: requireText(doc.displayName, "displayName"),
    installHint,
    versionArgs: requireStringList(doc.versionArgs, "versionArgs", 1),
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
    meteredApiEnvVars: parseMeteredEnvVars(doc.meteredApiEnvVars),
    authModeDescription: requireText(doc.authModeDescription, "authModeDescription"),
  };
}

const BUILTIN_RAW: readonly unknown[] = [codexJson, geminiJson, claudeJson, antigravityJson];

export function createBuiltinCatalog(
  extraDescriptors: readonly ProviderDescriptor[] = [],
): ProviderCatalogPort {
  const byId = new Map<string, ProviderDescriptor>();
  for (const raw of BUILTIN_RAW) {
    const parsed = parseProviderDescriptor(raw);
    byId.set(parsed.id, parsed);
  }
  for (const custom of extraDescriptors) {
    const validated = parseProviderDescriptor(custom);
    byId.set(validated.id, validated);
  }
  const ordered = [...byId.values()];
  return {
    list: () => ordered,
    get: (id) => byId.get(id),
  };
}

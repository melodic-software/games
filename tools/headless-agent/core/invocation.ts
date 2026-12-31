import type { HarnessDescriptor, InvocationPlan, InvocationRequest, SandboxMode } from "./ports.ts";

const SAFE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/@-]*$/;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const ALL_SANDBOX_MODES: ReadonlySet<string> = new Set([
  "read-only",
  "workspace-write",
  "unsandboxed",
]);

export const MAX_ARGV_PROMPT_BYTES = 65_536;

export class PreconditionError extends Error {
  readonly exitCode = 2 as const;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PreconditionError";
  }
}

export const ALL_SUBSCRIPTION_AUTH_ENV_VARS: ReadonlySet<string> = new Set([
  "CLAUDE_CODE_OAUTH_TOKEN",
  "GOOGLE_CLOUD_PROJECT",
  "GOOGLE_CLOUD_PROJECT_ID",
]);

export const ALL_METERED_ENV_VARS: ReadonlySet<string> = new Set([
  "CODEX_API_KEY",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
  "OPENAI_ORG_ID",
  "OPENAI_PROJECT_ID",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "AWS_SESSION_TOKEN",
  "AWS_PROFILE",
  "AWS_REGION",
  "AWS_DEFAULT_REGION",
  "AWS_BEARER_TOKEN_BEDROCK",
  "CLOUD_ML_REGION",
  "ANTHROPIC_VERTEX_PROJECT_ID",
  "GOOGLE_APPLICATION_CREDENTIALS",
  "ANTHROPIC_FOUNDRY_API_KEY",
  "ANTHROPIC_FOUNDRY_RESOURCE",
  "ANTHROPIC_FOUNDRY_BASE_URL",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "GOOGLE_CLOUD_LOCATION",
  "ANTIGRAVITY_API_KEY",
]);

export const ALL_KNOWN_AUTH_ENV_VARS: ReadonlySet<string> = new Set([
  ...ALL_SUBSCRIPTION_AUTH_ENV_VARS,
  ...ALL_METERED_ENV_VARS,
]);

const ALLOWED_CHILD_ENV_VARS: ReadonlySet<string> = new Set([
  "PATH",
  "HOME",
  "USER",
  "LOGNAME",
  "SHELL",
  "TERM",
  "TZ",
  "LANG",
  "LANGUAGE",
  "COLORTERM",
  "NO_COLOR",
  "CI",
  "TMPDIR",
  "TMP",
  "TEMP",
  "DBUS_SESSION_BUS_ADDRESS",
  "CODEX_HOME",
  "CLAUDE_CONFIG_DIR",
  "GEMINI_CLI_HOME",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "SSL_CERT_FILE",
  "SSL_CERT_DIR",
  "NODE_EXTRA_CA_CERTS",
  "SYSTEMROOT",
  "WINDIR",
  "COMSPEC",
  "PATHEXT",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "USERPROFILE",
  "USERNAME",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
]);

const ALLOWED_CHILD_ENV_PREFIX_RE = /^(?:LC|XDG)_/;
const UTF8_ENCODER = new TextEncoder();

export function hasControlChar(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) {
      return true;
    }
  }
  return false;
}

export function requirePlainRecord(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new PreconditionError(`${label} must be a JSON record`);
  }
  return value as Record<string, unknown>;
}

export const isSandboxMode = (value: string): value is SandboxMode => ALL_SANDBOX_MODES.has(value);

export const isSafeModelName = (value: string): boolean =>
  value.length > 0 && !hasControlChar(value) && SAFE_MODEL_RE.test(value);

export function parsePositiveInt(raw: string): number | undefined {
  if (!POSITIVE_INT_RE.test(raw)) {
    return undefined;
  }
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export interface SanitizeEnvOptions {
  readonly meteredVars: readonly string[];
  readonly subscriptionVars?: readonly string[] | undefined;
  readonly allowMeteredApi: boolean;
}

export function buildSanitizedChildEnv(
  baseEnv: Readonly<Record<string, string | undefined>>,
  options: SanitizeEnvOptions,
): {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly strippedEnvVars: readonly string[];
} {
  const selectedSubscriptionUpper = new Set(
    (options.subscriptionVars ?? []).map((name) => name.toUpperCase()),
  );
  const selectedMeteredUpper = new Set(options.meteredVars.map((name) => name.toUpperCase()));
  const clean: Record<string, string | undefined> = {};
  const stripped: string[] = [];
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) {
      continue;
    }
    const upper = key.toUpperCase();
    if (selectedSubscriptionUpper.has(upper)) {
      clean[key] = value;
      continue;
    }
    if (selectedMeteredUpper.has(upper)) {
      if (options.allowMeteredApi) {
        clean[key] = value;
      } else {
        stripped.push(key);
      }
      continue;
    }
    if (ALL_KNOWN_AUTH_ENV_VARS.has(upper)) {
      stripped.push(key);
      continue;
    }
    if (ALLOWED_CHILD_ENV_VARS.has(upper) || ALLOWED_CHILD_ENV_PREFIX_RE.test(upper)) {
      clean[key] = value;
    }
  }
  return { env: clean, strippedEnvVars: stripped };
}

function assertArgvPromptWithinLimit(harnessId: string, argvElement: string): void {
  const byteLen = UTF8_ENCODER.encode(argvElement).byteLength;
  if (byteLen > MAX_ARGV_PROMPT_BYTES) {
    throw new PreconditionError(
      `prompt for argv-only harness "${harnessId}" exceeds ${MAX_ARGV_PROMPT_BYTES}-byte limit (${byteLen} bytes); shorten the prompt or use a stdin-capable harness`,
    );
  }
}

function appendPrompt(
  descriptor: HarnessDescriptor,
  prompt: string,
  args: string[],
): string | undefined {
  if (descriptor.promptDelivery === "stdin") {
    if (descriptor.stdinArg !== undefined) {
      args.push(descriptor.stdinArg);
    }
    return prompt;
  }
  if (descriptor.promptDelivery === "arg-after-double-dash") {
    assertArgvPromptWithinLimit(descriptor.id, prompt);
    args.push("--", prompt);
    return undefined;
  }
  const flag = descriptor.promptFlag;
  if (flag === undefined) {
    throw new PreconditionError(`harness "${descriptor.id}" missing promptFlag`);
  }
  const flagArg = `${flag}=${prompt}`;
  assertArgvPromptWithinLimit(descriptor.id, flagArg);
  args.push(flagArg);
  return undefined;
}

export function buildInvocation(
  descriptor: HarnessDescriptor,
  request: InvocationRequest,
): InvocationPlan {
  if (request.prompt.includes("\0")) {
    throw new PreconditionError("prompt must not contain NUL bytes");
  }
  if (request.prompt.trim().length === 0) {
    throw new PreconditionError("prompt must not be empty");
  }
  if (request.sandbox === "unsandboxed" && !request.allowUnsandboxed) {
    throw new PreconditionError("unsandboxed execution requires trusted allowUnsandboxed opt-in");
  }
  if (request.model !== undefined && !isSafeModelName(request.model)) {
    throw new PreconditionError(`unsafe model identifier "${request.model}"`);
  }
  const args: string[] = [...descriptor.headlessArgs];
  if (request.streamFormat === "jsonl") {
    args.push(...descriptor.streamArgs);
  }
  args.push(...descriptor.sandboxFlags[request.sandbox]);
  if (request.model !== undefined) {
    args.push(descriptor.modelFlag, request.model);
  }
  const stdinPayload = appendPrompt(descriptor, request.prompt, args);
  const { env, strippedEnvVars } = buildSanitizedChildEnv(request.baseEnv, {
    meteredVars: descriptor.meteredApiEnvVars,
    subscriptionVars: descriptor.subscriptionAuthEnvVars,
    allowMeteredApi: request.allowMeteredApi,
  });
  return {
    binary: request.binaryOverride ?? descriptor.binary,
    args,
    ...(stdinPayload === undefined ? {} : { stdinPayload }),
    env,
    strippedEnvVars,
    streamFormat: request.streamFormat,
  };
}

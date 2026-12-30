import type {
  InvocationPlan,
  InvocationRequest,
  ProviderDescriptor,
  SandboxMode,
} from "./ports.ts";

const SAFE_MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9_.:/@-]*$/;
const POSITIVE_INT_RE = /^[1-9]\d*$/;
const ALL_SANDBOX_MODES: ReadonlySet<string> = new Set([
  "read-only",
  "workspace-write",
  "unsandboxed",
]);

export class PreconditionError extends Error {
  readonly exitCode = 2 as const;

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = "PreconditionError";
  }
}

export const ALL_METERED_ENV_VARS: ReadonlySet<string> = new Set([
  "CODEX_API_KEY",
  "OPENAI_API_KEY",
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "CLAUDE_CODE_USE_BEDROCK",
  "CLAUDE_CODE_USE_VERTEX",
  "CLAUDE_CODE_USE_FOUNDRY",
  "GEMINI_API_KEY",
  "GOOGLE_API_KEY",
  "GOOGLE_GENAI_USE_VERTEXAI",
  "ANTIGRAVITY_API_KEY",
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

export function buildSanitizedChildEnv(
  baseEnv: Readonly<Record<string, string | undefined>>,
  meteredVars: readonly string[],
  allowMeteredApi: boolean,
): {
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly strippedEnvVars: readonly string[];
} {
  const selectedMeteredUpper = new Set(meteredVars.map((name) => name.toUpperCase()));
  const clean: Record<string, string | undefined> = {};
  const stripped: string[] = [];
  for (const [key, value] of Object.entries(baseEnv)) {
    if (value === undefined) {
      continue;
    }
    const upper = key.toUpperCase();
    if (selectedMeteredUpper.has(upper)) {
      if (allowMeteredApi) {
        clean[key] = value;
      } else {
        stripped.push(key);
      }
      continue;
    }
    if (ALL_METERED_ENV_VARS.has(upper)) {
      stripped.push(key);
      continue;
    }
    if (ALLOWED_CHILD_ENV_VARS.has(upper) || ALLOWED_CHILD_ENV_PREFIX_RE.test(upper)) {
      clean[key] = value;
    }
  }
  return { env: clean, strippedEnvVars: stripped };
}

function appendPrompt(
  descriptor: ProviderDescriptor,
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
    args.push("--", prompt);
    return undefined;
  }
  const flag = descriptor.promptFlag;
  if (flag === undefined) {
    throw new PreconditionError(`provider "${descriptor.id}" missing promptFlag`);
  }
  args.push(`${flag}=${prompt}`);
  return undefined;
}

export function buildInvocation(
  descriptor: ProviderDescriptor,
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
  const { env, strippedEnvVars } = buildSanitizedChildEnv(
    request.baseEnv,
    descriptor.meteredApiEnvVars,
    request.allowMeteredApi,
  );
  return {
    binary: request.binaryOverride ?? descriptor.binary,
    args,
    ...(stdinPayload === undefined ? {} : { stdinPayload }),
    env,
    strippedEnvVars,
    streamFormat: request.streamFormat,
  };
}

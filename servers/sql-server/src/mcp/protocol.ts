import { isPlainObject } from "../kernel/policy/values.ts";

export const PROTOCOL_VERSION = "2026-07-28";
export const LEGACY_PROTOCOL_VERSION = "2025-11-25";
export const SUPPORTED_VERSIONS = Object.freeze([PROTOCOL_VERSION] as const);

const SKILLS_EXTENSION = "io.modelcontextprotocol/skills";
export const LEGACY_CAPABILITIES = Object.freeze({
  tools: Object.freeze({ listChanged: false }),
  resources: Object.freeze({}),
});
export const CAPABILITIES = Object.freeze({
  ...LEGACY_CAPABILITIES,
  extensions: Object.freeze({ [SKILLS_EXTENSION]: Object.freeze({}) }),
});

export const CACHE_HINTS = Object.freeze({ ttlMs: 300_000, cacheScope: "public" } as const);

export interface SkillsSource {
  readonly resources: readonly unknown[];
  readonly skills: readonly unknown[];
  read(uri: unknown): unknown;
  get(uri: unknown): unknown;
}

export const NO_SKILLS: Readonly<SkillsSource> = Object.freeze({
  resources: Object.freeze([]),
  skills: Object.freeze([]),
  read: () => undefined,
  get: () => undefined,
});

export const META_VERSION = "io.modelcontextprotocol/protocolVersion";
const META_CAPABILITIES = "io.modelcontextprotocol/clientCapabilities";
export const META_SERVER_INFO = "io.modelcontextprotocol/serverInfo";
export const META_CLIENT_INFO = "io.modelcontextprotocol/clientInfo";

export const ERROR_CODES = Object.freeze({
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  unsupportedProtocolVersion: -32022,
  resourceNotFound: -32002,
} as const);

export type JsonRpcId = string | number;

export interface JsonRpcErrorResponse {
  readonly jsonrpc: "2.0";
  readonly id: JsonRpcId | null;
  readonly error: {
    readonly code: number;
    readonly message: string;
    readonly data?: unknown;
  };
}

interface JsonRpcSuccessResponse {
  readonly jsonrpc: "2.0";
  readonly id: JsonRpcId;
  readonly result: unknown;
}

export type JsonRpcResponse = JsonRpcErrorResponse | JsonRpcSuccessResponse;

export class RpcError extends Error {
  readonly code: number;
  readonly data: unknown;

  constructor(code: number, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

export const clientName = (info: unknown): string | undefined =>
  isPlainObject(info) && typeof info.name === "string" && info.name !== "" ? info.name : undefined;

export const isId = (value: unknown): value is JsonRpcId =>
  typeof value === "string" || Number.isInteger(value);

export const isCancelledError = (error: unknown): boolean =>
  isPlainObject(error) && Boolean(error.cancelled);

export function errorResponse(
  id: JsonRpcId | null,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcErrorResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: data === undefined ? { code, message } : { code, message, data },
  };
}

export function toolResult(data: unknown): {
  readonly content: readonly [{ readonly type: "text"; readonly text: string }];
  readonly isError: false;
} {
  const text = data === undefined ? "null" : JSON.stringify(data);
  return { content: [{ type: "text", text }], isError: false };
}

export const withNotes = (data: unknown, notes: Readonly<Record<string, unknown>>): unknown =>
  Object.keys(notes).length === 0 || !isPlainObject(data) ? data : { ...data, ...notes };

export const toolError = (
  message: string,
  refusal?: Readonly<Record<string, unknown>>,
): {
  readonly content: readonly [{ readonly type: "text"; readonly text: string }];
  readonly structuredContent?: Record<string, unknown>;
  readonly isError: true;
} => ({
  content: [
    {
      type: "text",
      text: refusal === undefined ? message : `${message}\n${JSON.stringify(refusal)}`,
    },
  ],
  ...(refusal === undefined ? {} : { structuredContent: { ...refusal, message } }),
  isError: true,
});

export function parseModernMeta(params: Record<string, unknown>): {
  readonly meta: Record<string, unknown>;
  readonly modern: boolean;
} {
  const meta = isPlainObject(params._meta) ? params._meta : {};
  const modern = Object.hasOwn(meta, META_VERSION);
  if (!modern) {
    return { meta, modern: false };
  }
  if (meta[META_VERSION] !== PROTOCOL_VERSION) {
    throw new RpcError(ERROR_CODES.unsupportedProtocolVersion, "Unsupported protocol version", {
      supported: SUPPORTED_VERSIONS,
      requested: meta[META_VERSION],
    });
  }
  if (!isPlainObject(meta[META_CAPABILITIES])) {
    throw new RpcError(ERROR_CODES.invalidParams, `_meta is missing ${META_CAPABILITIES}`);
  }
  return { meta, modern: true };
}

export type ValidatedEnvelope =
  | { readonly response: JsonRpcResponse | null }
  | { readonly id: JsonRpcId; readonly method: string; readonly params: Record<string, unknown> };

export function validateEnvelope(message: unknown): ValidatedEnvelope {
  if (!isPlainObject(message) || message.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return {
      response: errorResponse(
        isPlainObject(message) && isId(message.id) ? message.id : null,
        ERROR_CODES.invalidRequest,
        "Invalid Request",
      ),
    };
  }
  if (!Object.hasOwn(message, "id")) {
    return { response: null };
  }
  if (!isId(message.id)) {
    return {
      response: errorResponse(
        null,
        ERROR_CODES.invalidRequest,
        "Invalid Request: the id must be a string or an integer",
      ),
    };
  }
  const params = message.params ?? {};
  if (!isPlainObject(params)) {
    return {
      response: errorResponse(message.id, ERROR_CODES.invalidParams, "params must be an object"),
    };
  }
  return { id: message.id, method: message.method, params };
}

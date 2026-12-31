import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";

import type { FenceCheck } from "../kernel/policy/project-fence.ts";
import type {
  ToolCallClock,
  ToolRegistry,
  ToolRegistryState,
} from "../kernel/policy/tool-registry.ts";
import { describeError } from "../kernel/session/session.ts";
import { formatToolFailure, readOnlyMethod } from "./dispatch.ts";
import {
  CACHE_HINTS,
  clientName,
  ERROR_CODES,
  errorResponse,
  isCancelledError,
  type JsonRpcId,
  type JsonRpcResponse,
  LEGACY_CAPABILITIES,
  LEGACY_PROTOCOL_VERSION,
  META_CLIENT_INFO,
  META_SERVER_INFO,
  NO_SKILLS,
  PROTOCOL_VERSION,
  parseModernMeta,
  RpcError,
  type SkillsSource,
  toolResult,
  validateEnvelope,
  withNotes,
} from "./protocol.ts";
import {
  handleCancelNotification,
  isCancel,
  scrubStrings,
  type TrackedCall,
  trackToolCall,
} from "./stdio-scrub.ts";

export { CACHE_HINTS, ERROR_CODES, LEGACY_PROTOCOL_VERSION, PROTOCOL_VERSION };

export interface ServerInfo {
  readonly name: string;
  readonly version: string;
}

export interface ServerGenerationsState {
  current(): ToolRegistryState;
  notes(): object;
}

export interface ServerStatsRecorder {
  record(fields: Readonly<Record<string, unknown>>): void;
}

export interface CreateServerOptions {
  readonly registry: ToolRegistry;
  readonly state: ToolRegistryState | ServerGenerationsState;
  readonly serverInfo?: ServerInfo | undefined;
  readonly log?: ((line: string) => void) | undefined;
  readonly clock?: ToolCallClock | undefined;
  readonly skills?: SkillsSource | undefined;
  readonly stats?: ServerStatsRecorder | undefined;
  readonly fence?: FenceCheck | undefined;
}

export interface McpServer {
  handle(
    message: unknown,
    context?: { readonly signal?: AbortSignal | undefined },
  ): Promise<JsonRpcResponse | null>;
}

export interface ServeStdioOptions {
  readonly input?: Readable | undefined;
  readonly output?: Writable | undefined;
  readonly redact?: ((text: string) => string) | undefined;
  readonly redactValues?: ((text: string) => string) | undefined;
}

const noop = (): void => {};
const EOF_GRACE_MS = 1_000;

const isGenerations = (
  state: ToolRegistryState | ServerGenerationsState,
): state is ServerGenerationsState =>
  typeof (state as ServerGenerationsState).current === "function";

export function createServer({
  registry,
  state,
  serverInfo = { name: "sql-server", version: "0.0.0" },
  log = noop,
  clock,
  skills = NO_SKILLS,
  stats,
  fence,
}: CreateServerOptions): McpServer {
  const generations = isGenerations(state) ? state : undefined;
  let initializedClient: string | undefined;

  async function dispatchToolCall(
    params: Record<string, unknown>,
    {
      meta,
      modern,
      signal,
    }: {
      readonly meta: Record<string, unknown>;
      readonly modern: boolean;
      readonly signal?: AbortSignal | undefined;
    },
  ) {
    const name = params.name;
    if (typeof name !== "string" || !registry.has(name)) {
      throw new RpcError(ERROR_CODES.invalidParams, `Unknown tool: ${String(name)}`);
    }
    const startedAt = clock?.monotonic();
    const served = generations === undefined ? (state as ToolRegistryState) : generations.current();
    const notes = (): Readonly<Record<string, unknown>> =>
      generations === undefined ? {} : (generations.notes() as Readonly<Record<string, unknown>>);
    try {
      const client = modern ? clientName(meta[META_CLIENT_INFO]) : initializedClient;
      const record =
        stats === undefined
          ? undefined
          : (fields: Readonly<Record<string, unknown>>) => stats.record(fields);
      const data = await registry.call(served, name, params.arguments, {
        signal,
        startedAt,
        client,
        clock,
        stats: record,
        fence,
      });
      return toolResult(withNotes(data, notes()));
    } catch (error: unknown) {
      if (isCancelledError(error)) {
        throw error;
      }
      return formatToolFailure(name, error, notes(), log);
    }
  }

  async function dispatch(
    method: string,
    params: Record<string, unknown>,
    { signal }: { readonly signal?: AbortSignal | undefined } = {},
  ): Promise<unknown> {
    if (method === "initialize") {
      initializedClient = clientName(params.clientInfo);
      return {
        protocolVersion: LEGACY_PROTOCOL_VERSION,
        capabilities: LEGACY_CAPABILITIES,
        serverInfo,
      };
    }
    const { meta, modern } = parseModernMeta(params);
    const complete = (result: Record<string, unknown>): Record<string, unknown> =>
      modern
        ? { resultType: "complete", ...result, _meta: { [META_SERVER_INFO]: serverInfo } }
        : result;
    const cacheable = (result: Record<string, unknown>): Record<string, unknown> =>
      complete(modern ? { ...result, ...CACHE_HINTS } : result);
    if (method === "tools/call") {
      return complete(await dispatchToolCall(params, { meta, modern, signal }));
    }
    return readOnlyMethod(method, params, { modern, complete, cacheable, registry, skills });
  }

  async function handle(
    message: unknown,
    context: { readonly signal?: AbortSignal | undefined } = {},
  ): Promise<JsonRpcResponse | null> {
    const validated = validateEnvelope(message);
    if ("response" in validated) {
      return validated.response;
    }
    const { id, method, params } = validated;
    try {
      return { jsonrpc: "2.0", id, result: await dispatch(method, params, context) };
    } catch (error: unknown) {
      if (isCancelledError(error)) {
        return null;
      }
      if (error instanceof RpcError) {
        return errorResponse(id, error.code, error.message, error.data);
      }
      log(
        `sql-server: event=internal-error method=${JSON.stringify(method)} error=${describeError(error)}`,
      );
      return errorResponse(id, ERROR_CODES.internal, "Internal error");
    }
  }

  return { handle };
}

export function serveStdio(
  server: McpServer,
  {
    input = process.stdin,
    output = process.stdout,
    redact,
    redactValues = redact,
  }: ServeStdioOptions = {},
): Promise<void> {
  const redactor =
    redact === undefined ? undefined : { redact, redactValues: redactValues ?? redact };
  const write = (message: unknown): void => {
    const payload = redactor === undefined ? message : scrubStrings(message, redactor);
    output.write(`${JSON.stringify(payload)}\n`);
  };
  const lines = createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY });
  output.on("error", () => lines.close());
  const inFlight = new Set<Promise<void>>();
  const calls = new Map<JsonRpcId, TrackedCall>();
  lines.on("line", (line) => {
    if (line.trim() === "") {
      return;
    }
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      write(errorResponse(null, ERROR_CODES.parse, "Parse error"));
      return;
    }
    if (isCancel(message)) {
      handleCancelNotification(message, calls);
      return;
    }
    const call = trackToolCall(message, calls);
    const task = server
      .handle(message, { signal: call?.controller.signal })
      .then((response) => {
        if (response && !call?.cancelled && !output.destroyed) {
          write(response);
        }
      })
      .finally(() => {
        inFlight.delete(task);
        if (call !== undefined) {
          calls.delete((message as { readonly id: JsonRpcId }).id);
        }
      });
    inFlight.add(task);
  });
  return new Promise<void>((resolve) => {
    lines.once("close", () => {
      const grace = setTimeout(() => {
        for (const call of calls.values()) {
          call.controller.abort();
        }
      }, EOF_GRACE_MS);
      void Promise.allSettled([...inFlight]).then(() => {
        clearTimeout(grace);
        resolve();
      });
    });
  });
}

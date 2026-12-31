import type { AgentEvent, StreamFormat } from "./ports.ts";

const MAX_TOOL_DETAIL_LENGTH = 120;
const TOOL_DETAIL_FIELDS = ["command", "file_path", "path", "pattern", "query", "url"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readNestedText(value: unknown): string | undefined {
  if (typeof value === "string") {
    return value;
  }
  if (Array.isArray(value)) {
    const parts = value.map(readNestedText).filter((part): part is string => Boolean(part));
    return parts.length > 0 ? parts.join("\n") : undefined;
  }
  if (!isRecord(value)) {
    return undefined;
  }
  for (const field of ["text", "message", "content", "output", "response", "result"]) {
    const found = readNestedText(value[field]);
    if (found !== undefined) {
      return found;
    }
  }
  return undefined;
}

function readToolDetail(input: unknown): string | undefined {
  if (!isRecord(input)) {
    return undefined;
  }
  for (const field of TOOL_DETAIL_FIELDS) {
    const value = input[field];
    if (typeof value === "string" && value.trim().length > 0) {
      const compact = value.trim().replaceAll(/\s+/g, " ");
      return compact.length <= MAX_TOOL_DETAIL_LENGTH
        ? compact
        : `${compact.slice(0, MAX_TOOL_DETAIL_LENGTH - 3)}...`;
    }
  }
  return undefined;
}

function readToolLabel(record: Record<string, unknown>, fallback: string): string {
  const name =
    typeof record.name === "string" && record.name.length > 0
      ? record.name
      : typeof record.tool === "string" && record.tool.length > 0
        ? record.tool
        : fallback;
  const detail = readToolDetail(record.input ?? record.parameters ?? record.args);
  return detail === undefined ? name : `${name}: ${detail}`;
}

function classifyCodexItem(
  item: Record<string, unknown>,
  raw: Record<string, unknown>,
): AgentEvent {
  const itemType = typeof item.type === "string" ? item.type : "";
  if (itemType === "agent_message" || itemType === "message") {
    return { kind: "message", text: readNestedText(item) ?? "", raw };
  }
  if (
    itemType === "command_execution" ||
    itemType === "file_change" ||
    itemType === "mcp_tool_call"
  ) {
    const detail =
      typeof item.command === "string"
        ? item.command
        : typeof item.tool === "string"
          ? item.tool
          : itemType;
    return { kind: "tool", text: detail, raw };
  }
  return { kind: "raw", text: readNestedText(item) ?? itemType, raw };
}

const ERROR_TYPES: ReadonlySet<string> = new Set(["error", "turn.failed"]);
const RESULT_TYPES: ReadonlySet<string> = new Set(["turn.completed", "result"]);
const TOOL_TYPES: ReadonlySet<string> = new Set(["tool_use", "tool_call", "tool_result"]);
const MESSAGE_TYPES: ReadonlySet<string> = new Set(["assistant", "message", "content_block_delta"]);

function classifyContentBlock(
  block: unknown,
  raw: Record<string, unknown>,
): AgentEvent | undefined {
  if (typeof block === "string") {
    return block.length > 0 ? { kind: "message", text: block, raw } : undefined;
  }
  if (!isRecord(block)) {
    return undefined;
  }
  const blockType = typeof block.type === "string" ? block.type : undefined;
  if (blockType !== undefined && TOOL_TYPES.has(blockType)) {
    return { kind: "tool", text: readToolLabel(block, blockType), raw };
  }
  if (blockType !== undefined && blockType !== "text") {
    return undefined;
  }
  const text = readNestedText(block);
  return text !== undefined && text.length > 0 ? { kind: "message", text, raw } : undefined;
}

function classifyContentBlocks(
  blocks: readonly unknown[],
  raw: Record<string, unknown>,
): readonly AgentEvent[] {
  const events: AgentEvent[] = [];
  for (const block of blocks) {
    const event = classifyContentBlock(block, raw);
    if (event !== undefined) {
      events.push(event);
    }
  }
  return events;
}

function classifyMessageRecord(record: Record<string, unknown>, type: string): AgentEvent {
  if (typeof record.role === "string" && record.role !== "assistant") {
    return { kind: "raw", text: readNestedText(record) ?? type, raw: record };
  }
  const isDelta = record.delta === true || type === "content_block_delta";
  const text =
    readNestedText(record.message) ?? readNestedText(record.delta) ?? readNestedText(record) ?? "";
  if (text.length === 0) {
    return { kind: "raw", text: type, raw: record };
  }
  return isDelta
    ? { kind: "message", text, delta: true, raw: record }
    : { kind: "message", text, raw: record };
}

function classifyTypedEvent(record: Record<string, unknown>, type: string): readonly AgentEvent[] {
  if (ERROR_TYPES.has(type)) {
    return [
      {
        kind: "error",
        text: readNestedText(record.error) ?? readNestedText(record) ?? type,
        raw: record,
      },
    ];
  }
  if (type === "item.completed" && isRecord(record.item)) {
    return [classifyCodexItem(record.item, record)];
  }
  if (RESULT_TYPES.has(type)) {
    return [{ kind: "result", text: readNestedText(record) ?? "", raw: record }];
  }
  if (TOOL_TYPES.has(type)) {
    return [{ kind: "tool", text: readToolLabel(record, type), raw: record }];
  }
  if (type === "assistant" && isRecord(record.message) && Array.isArray(record.message.content)) {
    return classifyContentBlocks(record.message.content, record);
  }
  if (MESSAGE_TYPES.has(type)) {
    return [classifyMessageRecord(record, type)];
  }
  return [{ kind: "raw", text: readNestedText(record) ?? type, raw: record }];
}

function classifyEnvelope(record: Record<string, unknown>, line: string): AgentEvent {
  if (typeof record.error === "string" && record.error.length > 0) {
    return { kind: "error", text: record.error, raw: record };
  }
  if (isRecord(record.error)) {
    return {
      kind: "error",
      text: readNestedText(record.error) ?? line,
      raw: record,
    };
  }
  if (typeof record.response === "string") {
    return {
      kind: record.status === "SUCCESS" ? "result" : "message",
      text: record.response,
      raw: record,
    };
  }
  return { kind: "raw", text: line, raw: record };
}

export function parseStreamLine(line: string, format: StreamFormat): readonly AgentEvent[] {
  if (format === "text") {
    return [{ kind: "message", text: line }];
  }
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return [];
  }
  if (!trimmed.startsWith("{")) {
    return [{ kind: "raw", text: trimmed }];
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return [{ kind: "raw", text: trimmed }];
  }
  if (!isRecord(parsed)) {
    return [{ kind: "raw", text: trimmed, raw: parsed }];
  }
  if (typeof parsed.type === "string") {
    return classifyTypedEvent(parsed, parsed.type);
  }
  return [classifyEnvelope(parsed, trimmed)];
}

export function extractFinalText(events: readonly AgentEvent[]): string {
  const results = events.filter((event) => event.kind === "result" && event.text.length > 0);
  if (results.length > 0) {
    return results.map((event) => event.text).join("\n");
  }
  const parts: string[] = [];
  let prevWasDelta = false;
  for (const event of events) {
    if (event.kind !== "message") {
      continue;
    }
    if (event.delta === true) {
      if (prevWasDelta && parts.length > 0) {
        parts[parts.length - 1] = `${parts[parts.length - 1] ?? ""}${event.text}`;
      } else {
        parts.push(event.text);
        prevWasDelta = true;
      }
      continue;
    }
    parts.push(event.text);
    prevWasDelta = false;
  }
  return parts.join("\n");
}

export interface IncrementalStreamParser {
  push(chunk: string): readonly AgentEvent[];
  flush(): readonly AgentEvent[];
}

export function createStreamParser(format: StreamFormat): IncrementalStreamParser {
  let pending = "";
  return {
    push(chunk: string): readonly AgentEvent[] {
      pending += chunk;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      const events: AgentEvent[] = [];
      for (const line of lines) {
        events.push(...parseStreamLine(line, format));
      }
      return events;
    },
    flush(): readonly AgentEvent[] {
      const remaining = pending;
      pending = "";
      if (remaining.length === 0) {
        return [];
      }
      return parseStreamLine(remaining, format);
    },
  };
}

export function parseStreamText(text: string, format: StreamFormat): readonly AgentEvent[] {
  const parser = createStreamParser(format);
  return [...parser.push(text), ...parser.flush()];
}

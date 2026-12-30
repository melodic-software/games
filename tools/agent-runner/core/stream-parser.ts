import type { AgentEvent, StreamFormat } from "./ports.ts";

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

function readToolLabel(record: Record<string, unknown>, fallback: string): string {
  const inputText = readNestedText(record.input);
  if (inputText !== undefined) {
    return inputText;
  }
  if (typeof record.name === "string") {
    return record.name;
  }
  return typeof record.tool === "string" ? record.tool : fallback;
}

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
    const text =
      readNestedText(record.message) ??
      readNestedText(record.delta) ??
      readNestedText(record) ??
      "";
    return [{ kind: "message", text, raw: record }];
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
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return [];
  }
  if (format === "text") {
    return [{ kind: "message", text: line }];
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
      return parseStreamLine(remaining, format);
    },
  };
}

export function parseStreamText(text: string, format: StreamFormat): readonly AgentEvent[] {
  const parser = createStreamParser(format);
  return [...parser.push(text), ...parser.flush()];
}

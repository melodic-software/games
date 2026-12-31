import { isPlainObject } from "../kernel/policy/values.ts";
import { isId, type JsonRpcId } from "./protocol.ts";

export interface StdioRedactor {
  readonly redact: (text: string) => string;
  readonly redactValues: (text: string) => string;
}

export interface TrackedCall {
  readonly controller: AbortController;
  cancelled: boolean;
}

export const isCancel = (message: unknown): message is Record<string, unknown> =>
  isPlainObject(message) &&
  message.method === "notifications/cancelled" &&
  !Object.hasOwn(message, "id");

const mapStrings = (value: unknown, redact: (text: string) => string): unknown => {
  if (typeof value === "string") {
    return redact(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => mapStrings(item, redact));
  }
  return isPlainObject(value)
    ? Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, mapStrings(item, redact)]),
      )
    : value;
};

function scrubbedResultText(
  value: Record<string, unknown>,
  scrubbed: Record<string, unknown>,
  redactor: StdioRedactor,
): string | undefined {
  const content = value.content;
  const first = Array.isArray(content) && isPlainObject(content[0]) ? content[0] : undefined;
  const text = first?.text;
  if (typeof text !== "string") {
    return undefined;
  }
  if (Object.is(value.isError, false) && !Object.hasOwn(value, "structuredContent")) {
    try {
      return JSON.stringify(mapStrings(JSON.parse(text), redactor.redactValues));
    } catch {
      return undefined;
    }
  }
  if (!Object.is(value.isError, true) || !isPlainObject(value.structuredContent)) {
    return undefined;
  }
  const { message, ...fields } = value.structuredContent;
  if (text !== `${String(message)}\n${JSON.stringify(fields)}`) {
    return undefined;
  }
  const scrubbedStructured = isPlainObject(scrubbed.structuredContent)
    ? scrubbed.structuredContent
    : {};
  const { message: scrubbedMessage, ...scrubbedFields } = scrubbedStructured;
  return `${String(scrubbedMessage)}\n${JSON.stringify(scrubbedFields)}`;
}

export function scrubStrings(value: unknown, redactor: StdioRedactor): unknown {
  if (typeof value === "string") {
    return redactor.redact(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubStrings(item, redactor));
  }
  if (!isPlainObject(value)) {
    return value;
  }
  const scrubbed = Object.fromEntries(
    Object.entries(value).map(([key, item]) => [key, scrubStrings(item, redactor)]),
  );
  const text = scrubbedResultText(value, scrubbed, redactor);
  if (
    text === undefined ||
    !Array.isArray(scrubbed.content) ||
    !isPlainObject(scrubbed.content[0])
  ) {
    return scrubbed;
  }
  return {
    ...scrubbed,
    content: [{ ...scrubbed.content[0], text }, ...scrubbed.content.slice(1)],
  };
}

export function handleCancelNotification(
  message: Record<string, unknown>,
  calls: Map<JsonRpcId, TrackedCall>,
): void {
  const requestId = isPlainObject(message.params) ? message.params.requestId : undefined;
  const call = isId(requestId) ? calls.get(requestId) : undefined;
  if (call !== undefined) {
    call.cancelled = true;
    call.controller.abort();
  }
}

export function trackToolCall(
  message: unknown,
  calls: Map<JsonRpcId, TrackedCall>,
): TrackedCall | undefined {
  if (
    !isPlainObject(message) ||
    message.method !== "tools/call" ||
    !isId(message.id) ||
    calls.has(message.id)
  ) {
    return undefined;
  }
  const call: TrackedCall = { controller: new AbortController(), cancelled: false };
  calls.set(message.id, call);
  return call;
}

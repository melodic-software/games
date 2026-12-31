import assert from "node:assert/strict";
import test from "node:test";

import type { AgentEvent } from "./ports.ts";
import { createStreamParser, extractFinalText, parseStreamText } from "./stream-parser.ts";

test("stream-parser normalizes codex, claude, gemini, antigravity, and raw lines across arbitrary chunk splits", () => {
  const payload = [
    JSON.stringify({ type: "thread.started", thread_id: "thread_1" }),
    JSON.stringify({
      type: "item.completed",
      item: { type: "agent_message", text: "Inspecting workspace" },
    }),
    JSON.stringify({
      type: "item.completed",
      item: { type: "command_execution", command: "npm test" },
    }),
    JSON.stringify({
      type: "tool_use",
      name: "read_file",
      parameters: { path: "README.md" },
    }),
    JSON.stringify({
      type: "assistant",
      message: { content: [{ text: "Summary line" }] },
    }),
    JSON.stringify({ status: "SUCCESS", response: "All checks passed" }),
    JSON.stringify({ type: "turn.failed", error: { message: "rate limited" } }),
    "plain non-json status line",
    "{broken json",
  ].join("\n");

  const whole = parseStreamText(payload, "jsonl");
  assert.deepEqual(
    whole.map((event) => ({ kind: event.kind, text: event.text })),
    [
      { kind: "raw", text: "thread.started" },
      { kind: "message", text: "Inspecting workspace" },
      { kind: "tool", text: "npm test" },
      { kind: "tool", text: "read_file: README.md" },
      { kind: "message", text: "Summary line" },
      { kind: "result", text: "All checks passed" },
      { kind: "error", text: "rate limited" },
      { kind: "raw", text: "plain non-json status line" },
      { kind: "raw", text: "{broken json" },
    ],
  );

  const parser = createStreamParser("jsonl");
  const incremental: AgentEvent[] = [];
  for (let offset = 0; offset < payload.length; offset += 7) {
    incremental.push(...parser.push(payload.slice(offset, offset + 7)));
  }
  incremental.push(...parser.flush());
  assert.deepEqual(incremental, whole);
});

test("stream-parser ignores Gemini user-role echoes and merges assistant delta chunks without spurious newlines", () => {
  const geminiFixture = [
    JSON.stringify({
      type: "init",
      session_id: "abc123def",
      model: "gemini-2.5-flash",
      timestamp: "2026-06-06T10:00:00Z",
    }),
    JSON.stringify({
      type: "message",
      role: "user",
      content: "Explain the diff in one sentence.",
      timestamp: "2026-06-06T10:00:01Z",
    }),
    JSON.stringify({
      type: "message",
      role: "assistant",
      delta: true,
      content: "The diff ",
      timestamp: "2026-06-06T10:00:03Z",
    }),
    JSON.stringify({
      type: "message",
      role: "assistant",
      delta: true,
      content: "adds strict isolation ",
      timestamp: "2026-06-06T10:00:03Z",
    }),
    JSON.stringify({
      type: "message",
      role: "assistant",
      delta: true,
      content: "for untrusted repos.",
      timestamp: "2026-06-06T10:00:04Z",
    }),
    JSON.stringify({
      type: "result",
      status: "success",
      stats: { input_tokens: 12, output_tokens: 45, latency_ms: 1250 },
      timestamp: "2026-06-06T10:00:05Z",
    }),
  ].join("\n");

  const events = parseStreamText(geminiFixture, "jsonl");
  assert.equal(events[0]?.kind, "raw");
  assert.equal(events[1]?.kind, "raw");
  assert.equal(events[2]?.kind, "message");
  assert.equal(events[2]?.kind === "message" && events[2].delta, true);
  assert.equal(events[5]?.kind, "result");
  assert.equal(events[5]?.text, "");

  assert.equal(extractFinalText(events), "The diff adds strict isolation for untrusted repos.");
});

test("stream-parser preserves blank lines in plain-text fallback mode for Markdown and code blocks", () => {
  const markdown = [
    "Paragraph one.",
    "",
    "```ts",
    "const a = 1;",
    "",
    "const b = 2;",
    "```",
    "",
  ].join("\n");

  const events = parseStreamText(markdown, "text");
  assert.equal(events.length, 7);
  assert.equal(events[1]?.text, "");
  assert.equal(events[4]?.text, "");
  assert.equal(
    extractFinalText(events),
    "Paragraph one.\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```",
  );
});

test("stream-parser leaves textless turn.completed empty so preceding answer is preserved", () => {
  const payload = [
    JSON.stringify({
      type: "item.completed",
      item: { type: "agent_message", text: "Actual final answer" },
    }),
    JSON.stringify({
      type: "turn.completed",
      usage: { input_tokens: 10, output_tokens: 5 },
    }),
  ].join("\n");
  const events = parseStreamText(payload, "jsonl");
  assert.equal(events[0]?.kind, "message");
  assert.equal(events[0]?.text, "Actual final answer");
  assert.equal(events[1]?.kind, "result");
  assert.equal(events[1]?.text, "");
  assert.equal(extractFinalText(events), "Actual final answer");
});

test("stream-parser labels Claude Write and Bash tools by name and short descriptive fields without dumping file content", () => {
  const hugeBody = "SECRET_FILE_BODY_SHOULD_NOT_BE_LABEL\n".repeat(50);
  const payload = [
    JSON.stringify({
      type: "assistant",
      message: {
        content: [
          {
            type: "tool_use",
            id: "toolu_1",
            name: "Read",
            input: { file_path: "README.md" },
          },
          {
            type: "tool_use",
            id: "toolu_2",
            name: "Write",
            input: { file_path: "src/app.ts", content: hugeBody },
          },
        ],
      },
    }),
    JSON.stringify({
      type: "assistant",
      message: {
        content: [
          { type: "text", text: "Checking package" },
          {
            type: "tool_use",
            id: "toolu_3",
            name: "Bash",
            input: { command: "npm test -- --run" },
          },
          {
            type: "tool_use",
            id: "toolu_4",
            name: "CustomNote",
            input: { content: "body that must not leak into tool label" },
          },
          { type: "text", text: "Done checking" },
        ],
      },
    }),
  ].join("\n");

  const events = parseStreamText(payload, "jsonl");
  assert.deepEqual(
    events.map((event) => ({ kind: event.kind, text: event.text })),
    [
      { kind: "tool", text: "Read: README.md" },
      { kind: "tool", text: "Write: src/app.ts" },
      { kind: "message", text: "Checking package" },
      { kind: "tool", text: "Bash: npm test -- --run" },
      { kind: "tool", text: "CustomNote" },
      { kind: "message", text: "Done checking" },
    ],
  );
});

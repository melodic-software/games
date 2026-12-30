import assert from "node:assert/strict";
import test from "node:test";

import { createStreamParser, parseStreamText } from "./stream-parser.ts";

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
      input: { text: "README.md" },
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
      { kind: "tool", text: "README.md" },
      { kind: "message", text: "Summary line" },
      { kind: "result", text: "All checks passed" },
      { kind: "error", text: "rate limited" },
      { kind: "raw", text: "plain non-json status line" },
      { kind: "raw", text: "{broken json" },
    ],
  );

  const parser = createStreamParser("jsonl");
  const incremental = [];
  for (let offset = 0; offset < payload.length; offset += 7) {
    incremental.push(...parser.push(payload.slice(offset, offset + 7)));
  }
  incremental.push(...parser.flush());
  assert.deepEqual(incremental, whole);
});

test("stream-parser handles plain-text fallback mode cleanly", () => {
  const events = parseStreamText("first line\n\nsecond line\r\n", "text");
  assert.deepEqual(events, [
    { kind: "message", text: "first line" },
    { kind: "message", text: "second line" },
  ]);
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
});

test("stream-parser emits tool and message events for Claude nested assistant content blocks", () => {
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
            id: "toolu_2",
            name: "Bash",
            input: { text: "npm test" },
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
      { kind: "tool", text: "Read" },
      { kind: "message", text: "Checking package" },
      { kind: "tool", text: "npm test" },
      { kind: "message", text: "Done checking" },
    ],
  );
});

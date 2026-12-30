import assert from "node:assert/strict";
import test from "node:test";

import { buildInvocation } from "../core/config-merge.ts";
import { createBuiltinCatalog } from "../core/provider-catalog.ts";
import { createNodeProcessExec } from "./process-exec.ts";

test("process-exec terminates stalled process-group child on timeout without hanging", async () => {
  const exec = createNodeProcessExec();
  const started = Date.now();
  const result = await exec.run({
    command: process.execPath,
    args: ["-e", "setInterval(() => {}, 1000)"],
    timeoutMs: 250,
  });
  const elapsedMs = Date.now() - started;
  assert.equal(result.timedOut, true);
  assert.ok(elapsedMs < 4_000, `expected quick group teardown, took ${elapsedMs}ms`);
});

test("process-exec pipes stdin and actually removes metered API env vars from child process.env by default", async () => {
  const exec = createNodeProcessExec();
  const codex = createBuiltinCatalog().get("codex");
  assert.ok(codex !== undefined);

  const probeScript = [
    "let input = '';",
    "process.stdin.setEncoding('utf8');",
    "process.stdin.on('data', (c) => { input += c; });",
    "process.stdin.on('end', () => {",
    "  process.stdout.write(JSON.stringify({",
    "    stdin: input,",
    "    hasOpenAiKey: Object.hasOwn(process.env, 'OPENAI_API_KEY'),",
    "    keepVar: process.env.SAFE_KEEP ?? null",
    "  }));",
    "});",
  ].join(" ");

  const defaultPlan = buildInvocation(codex, {
    prompt: "--flag-like-prompt $(id)",
    sandbox: "read-only",
    allowUnsandboxed: false,
    allowMeteredApi: false,
    streamFormat: "jsonl",
    baseEnv: {
      PATH: process.env.PATH,
      OPENAI_API_KEY: "test-metered-key",
      SAFE_KEEP: "yes",
    },
  });
  const strippedRun = await exec.run({
    command: process.execPath,
    args: ["-e", probeScript],
    env: defaultPlan.env,
    stdinPayload: defaultPlan.stdinPayload,
    timeoutMs: 5_000,
  });
  assert.equal(strippedRun.exitCode, 0);
  const strippedBody = JSON.parse(strippedRun.stdout) as {
    readonly stdin: string;
    readonly hasOpenAiKey: boolean;
    readonly keepVar: string | null;
  };
  assert.equal(strippedBody.stdin, "--flag-like-prompt $(id)");
  assert.equal(strippedBody.hasOpenAiKey, false);
  assert.equal(strippedBody.keepVar, "yes");

  const optedInPlan = buildInvocation(codex, {
    prompt: "hello",
    sandbox: "read-only",
    allowUnsandboxed: false,
    allowMeteredApi: true,
    streamFormat: "jsonl",
    baseEnv: {
      PATH: process.env.PATH,
      OPENAI_API_KEY: "test-metered-key",
      SAFE_KEEP: "yes",
    },
  });
  const allowedRun = await exec.run({
    command: process.execPath,
    args: ["-e", probeScript],
    env: optedInPlan.env,
    stdinPayload: optedInPlan.stdinPayload,
    timeoutMs: 5_000,
  });
  assert.equal(allowedRun.exitCode, 0);
  const allowedBody = JSON.parse(allowedRun.stdout) as { readonly hasOpenAiKey: boolean };
  assert.equal(allowedBody.hasOpenAiKey, true);
});

test("process-exec truncates and stops child when stdout or stderr exceeds maxBytes", async () => {
  const exec = createNodeProcessExec();
  const stdoutRes = await exec.run({
    command: process.execPath,
    args: ["-e", "process.stdout.write('x'.repeat(20_000))"],
    maxBytes: 256,
    timeoutMs: 5_000,
  });
  assert.equal(stdoutRes.truncated, true);
  assert.ok(stdoutRes.stderr.includes("maxBytes"));

  const stderrRes = await exec.run({
    command: process.execPath,
    args: ["-e", "process.stderr.write('e'.repeat(20_000))"],
    maxBytes: 256,
    timeoutMs: 5_000,
  });
  assert.equal(stderrRes.truncated, true);
  assert.ok(stderrRes.stderr.includes("maxBytes"));
});

test("process-exec decodes multibyte UTF-8 characters cleanly across split stdout chunks", async () => {
  const exec = createNodeProcessExec();
  const received: string[] = [];
  const script = [
    "const buf = Buffer.from('café 🚀 done', 'utf8');",
    "process.stdout.write(buf.subarray(0, 4));",
    "setTimeout(() => { process.stdout.write(buf.subarray(4, 8));",
    "  setTimeout(() => process.stdout.write(buf.subarray(8)), 15);",
    "}, 15);",
  ].join(" ");
  const res = await exec.run({
    command: process.execPath,
    args: ["-e", script],
    timeoutMs: 5_000,
    onStdoutChunk: (chunk) => received.push(chunk),
  });
  assert.equal(res.exitCode, 0);
  assert.equal(received.join(""), "café 🚀 done");
  assert.equal(received.join("").includes("\uFFFD"), false);
});

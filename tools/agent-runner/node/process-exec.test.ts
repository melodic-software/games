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
    "    hasCodexKey: Object.hasOwn(process.env, 'CODEX_API_KEY'),",
    "    hasAnthropicKey: Object.hasOwn(process.env, 'ANTHROPIC_API_KEY'),",
    "    hasUnrelatedSecret: Object.hasOwn(process.env, 'UNRELATED_SECRET'),",
    "    lang: process.env.LANG ?? null",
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
      LANG: "C.UTF-8",
      OPENAI_API_KEY: "test-metered-key",
      CODEX_API_KEY: "test-codex-key",
      ANTHROPIC_API_KEY: "test-other-provider",
      UNRELATED_SECRET: "must-strip",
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
    readonly hasCodexKey: boolean;
    readonly hasAnthropicKey: boolean;
    readonly hasUnrelatedSecret: boolean;
    readonly lang: string | null;
  };
  assert.equal(strippedBody.stdin, "--flag-like-prompt $(id)");
  assert.equal(strippedBody.hasOpenAiKey, false);
  assert.equal(strippedBody.hasCodexKey, false);
  assert.equal(strippedBody.hasAnthropicKey, false);
  assert.equal(strippedBody.hasUnrelatedSecret, false);
  assert.equal(strippedBody.lang, "C.UTF-8");

  const optedInPlan = buildInvocation(codex, {
    prompt: "hello",
    sandbox: "read-only",
    allowUnsandboxed: false,
    allowMeteredApi: true,
    streamFormat: "jsonl",
    baseEnv: {
      PATH: process.env.PATH,
      LANG: "C.UTF-8",
      OPENAI_API_KEY: "test-metered-key",
      CODEX_API_KEY: "test-codex-key",
      ANTHROPIC_API_KEY: "test-other-provider",
      UNRELATED_SECRET: "must-strip",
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
  const allowedBody = JSON.parse(allowedRun.stdout) as {
    readonly hasOpenAiKey: boolean;
    readonly hasCodexKey: boolean;
    readonly hasAnthropicKey: boolean;
    readonly hasUnrelatedSecret: boolean;
  };
  assert.equal(allowedBody.hasOpenAiKey, true);
  assert.equal(allowedBody.hasCodexKey, true);
  assert.equal(allowedBody.hasAnthropicKey, false);
  assert.equal(allowedBody.hasUnrelatedSecret, false);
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

test("process-exec SIGKILLs SIGTERM-ignoring grandchild with ignored stdio when group leader exits early", {
  skip: process.platform === "win32",
}, async () => {
  const exec = createNodeProcessExec();
  const leaderScript = [
    "const { spawn } = require('node:child_process');",
    "const grandchild = spawn(process.execPath, ['-e', \"process.on('SIGTERM', () => {}); setInterval(() => {}, 1000);\"], { stdio: 'ignore' });",
    "process.stdout.write(String(grandchild.pid) + '\\n');",
    "process.on('SIGTERM', () => process.exit(0));",
    "setInterval(() => {}, 1000);",
  ].join(" ");
  const res = await exec.run({
    command: process.execPath,
    args: ["-e", leaderScript],
    timeoutMs: 300,
  });
  assert.equal(res.timedOut, true);
  const grandchildPid = Number(res.stdout.trim());
  assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 1);
  let alive = true;
  const deadline = Date.now() + 1_000;
  try {
    while (Date.now() < deadline) {
      try {
        process.kill(grandchildPid, 0);
        await new Promise((resolve) => setTimeout(resolve, 25));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ESRCH") {
          alive = false;
          break;
        }
      }
    }
    assert.equal(alive, false, `expected grandchild PID ${grandchildPid} to be killed`);
  } finally {
    if (alive) {
      try {
        process.kill(grandchildPid, "SIGKILL");
      } catch {
        // Why: grandchild may have exited between the liveness poll and cleanup.
      }
    }
  }
});

import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildInvocation } from "../core/config-merge.ts";
import { createBuiltinCatalog } from "../core/harness-catalog.ts";
import { createNodeProcessExec } from "./process-exec.ts";

const MINIMAL_ENV: Readonly<Record<string, string | undefined>> = { PATH: process.env.PATH };

async function waitForPidDead(pid: number, timeoutMs = 2_000): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      process.kill(pid, 0);
      await new Promise((resolve) => setTimeout(resolve, 25));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") {
        return true;
      }
    }
  }
  return false;
}

function killIfRunning(pid: number): void {
  try {
    process.kill(pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") {
      throw error;
    }
  }
}

test("process-exec terminates stalled process-group child on timeout without hanging", async () => {
  const exec = createNodeProcessExec();
  const started = Date.now();
  const result = await exec.run({
    command: process.execPath,
    args: ["-e", "setInterval(() => {}, 1000)"],
    env: MINIMAL_ENV,
    timeoutMs: 250,
  });
  const elapsedMs = Date.now() - started;
  assert.equal(result.timedOut, true);
  assert.ok(elapsedMs < 4_000, `expected quick group teardown, took ${elapsedMs}ms`);
});

test("process-exec pipes stdin and removes metered API env vars from child process.env by default", async () => {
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
      ANTHROPIC_API_KEY: "test-other-harness",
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
      ANTHROPIC_API_KEY: "test-other-harness",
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
    env: MINIMAL_ENV,
    maxBytes: 256,
    timeoutMs: 5_000,
  });
  assert.equal(stdoutRes.truncated, true);
  assert.ok(stdoutRes.stderr.includes("maxBytes"));

  const stderrRes = await exec.run({
    command: process.execPath,
    args: ["-e", "process.stderr.write('e'.repeat(20_000))"],
    env: MINIMAL_ENV,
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
    env: MINIMAL_ENV,
    timeoutMs: 5_000,
    onStdoutChunk: (chunk) => received.push(chunk),
  });
  assert.equal(res.exitCode, 0);
  assert.equal(res.signal, null);
  assert.equal(received.join(""), "café 🚀 done");
  assert.equal(received.join("").includes("\uFFFD"), false);
});

test("process-exec handles missing cwd without misreporting missingBinary, captures sync spawn errors, and records terminating signal", async () => {
  const exec = createNodeProcessExec();
  const missingCwd = await exec.run({
    command: process.execPath,
    args: ["-e", "process.exit(0)"],
    cwd: join(tmpdir(), `headless-agent-does-not-exist-${Date.now()}`),
    env: MINIMAL_ENV,
    timeoutMs: 5_000,
  });
  assert.equal(missingCwd.exitCode, null);
  assert.equal(missingCwd.missingBinary, false);
  assert.ok(missingCwd.stderr.length > 0);

  const syncSpawnError = await exec.run({
    command: process.execPath,
    args: ["bad\x00nul-arg"],
    env: MINIMAL_ENV,
    timeoutMs: 5_000,
  });
  assert.equal(syncSpawnError.exitCode, null);
  assert.equal(syncSpawnError.missingBinary, false);
  assert.ok(syncSpawnError.stderr.length > 0);

  if (process.platform !== "win32") {
    const killed = await exec.run({
      command: process.execPath,
      args: ["-e", "process.kill(process.pid, 'SIGKILL')"],
      env: MINIMAL_ENV,
      timeoutMs: 5_000,
    });
    assert.equal(killed.exitCode, null);
    assert.equal(killed.signal, "SIGKILL");
  }
});

test("process-exec SIGKILLs lingering grandchild with ignored stdio even after leader exits 0 normally", {
  skip: process.platform === "win32",
}, async () => {
  const exec = createNodeProcessExec();
  const leaderScript = [
    "const { spawn } = require('node:child_process');",
    "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
    "process.stdout.write(String(grandchild.pid) + '\\n');",
    "process.exit(0);",
  ].join(" ");
  const res = await exec.run({
    command: process.execPath,
    args: ["-e", leaderScript],
    env: MINIMAL_ENV,
    timeoutMs: 5_000,
  });
  assert.equal(res.exitCode, 0);
  const grandchildPid = Number(res.stdout.trim());
  assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 1);
  let dead = false;
  try {
    dead = await waitForPidDead(grandchildPid, 1_500);
    assert.equal(
      dead,
      true,
      `expected grandchild PID ${grandchildPid} to be killed on normal exit`,
    );
  } finally {
    if (!dead) {
      killIfRunning(grandchildPid);
    }
  }
});

test("process-exec settles quickly with exitCode 0 when leader exits 0 while a same-group grandchild inherits stdout", {
  skip: process.platform === "win32",
}, async () => {
  const exec = createNodeProcessExec();
  const leaderScript = [
    "const { spawn } = require('node:child_process');",
    "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: ['ignore', 'inherit', 'inherit'] });",
    "process.stdout.write(String(grandchild.pid) + '\\n');",
    "process.exit(0);",
  ].join(" ");
  const started = Date.now();
  const res = await exec.run({
    command: process.execPath,
    args: ["-e", leaderScript],
    env: MINIMAL_ENV,
    timeoutMs: 10_000,
  });
  const elapsedMs = Date.now() - started;
  const grandchildPid = Number(res.stdout.trim());
  try {
    assert.equal(res.exitCode, 0);
    assert.equal(res.timedOut, false);
    assert.ok(elapsedMs < 4_000, `expected settlement well before timeoutMs, took ${elapsedMs}ms`);
    assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 1);
    const dead = await waitForPidDead(grandchildPid, 1_500);
    assert.equal(dead, true, `expected same-group grandchild PID ${grandchildPid} to be killed`);
  } finally {
    if (Number.isInteger(grandchildPid) && grandchildPid > 1) {
      killIfRunning(grandchildPid);
    }
  }
});

test("process-exec settles quickly with exitCode 0 when leader exits 0 while a detached grandchild inherits stdout", {
  skip: process.platform === "win32",
}, async () => {
  const exec = createNodeProcessExec();
  const leaderScript = [
    "const { spawn } = require('node:child_process');",
    "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] });",
    "grandchild.unref();",
    "process.stdout.write(String(grandchild.pid) + '\\n');",
    "process.exit(0);",
  ].join(" ");
  const started = Date.now();
  const res = await exec.run({
    command: process.execPath,
    args: ["-e", leaderScript],
    env: MINIMAL_ENV,
    timeoutMs: 10_000,
  });
  const elapsedMs = Date.now() - started;
  const grandchildPid = Number(res.stdout.trim());
  try {
    assert.equal(res.exitCode, 0);
    assert.equal(res.timedOut, false);
    assert.ok(elapsedMs < 4_000, `expected settlement well before timeoutMs, took ${elapsedMs}ms`);
    assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 1);
  } finally {
    if (Number.isInteger(grandchildPid) && grandchildPid > 1) {
      killIfRunning(grandchildPid);
    }
  }
});

test("process-exec settles within bound when a setsid/detached grandchild inherits stdout and outlives group SIGKILL", {
  skip: process.platform === "win32",
}, async () => {
  const exec = createNodeProcessExec();
  const leaderScript = [
    "const { spawn } = require('node:child_process');",
    "const grandchild = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { detached: true, stdio: ['ignore', 'inherit', 'inherit'] });",
    "grandchild.unref();",
    "process.stdout.write(String(grandchild.pid) + '\\n');",
    "setInterval(() => {}, 1000);",
  ].join(" ");
  const started = Date.now();
  const res = await exec.run({
    command: process.execPath,
    args: ["-e", leaderScript],
    env: MINIMAL_ENV,
    timeoutMs: 250,
  });
  const elapsedMs = Date.now() - started;
  const grandchildPid = Number(res.stdout.trim());
  try {
    assert.equal(res.timedOut, true);
    assert.ok(
      elapsedMs < 4_000,
      `expected bounded settle despite detached pipe holder, took ${elapsedMs}ms`,
    );
    assert.ok(Number.isInteger(grandchildPid) && grandchildPid > 1);
  } finally {
    if (Number.isInteger(grandchildPid) && grandchildPid > 1) {
      killIfRunning(grandchildPid);
    }
  }
});

test("process-exec tears down detached child process group on SIGINT, SIGTERM, and SIGHUP", {
  skip: process.platform === "win32",
}, async () => {
  const execModuleUrl = new URL("./process-exec.ts", import.meta.url).href;
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    const runnerCode = [
      `const { createNodeProcessExec } = await import(${JSON.stringify(execModuleUrl)});`,
      "const exec = createNodeProcessExec();",
      "await exec.run({",
      "  command: process.execPath,",
      "  args: ['-e', 'console.log(process.pid); setInterval(() => {}, 1000);'],",
      "  env: { PATH: process.env.PATH },",
      "  timeoutMs: 30_000,",
      "  onStdoutChunk: (chunk) => process.stdout.write(chunk),",
      "});",
    ].join("\n");
    const helper = spawn(process.execPath, ["--input-type=module", "-e", runnerCode], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let childPid = 0;
    try {
      childPid = await new Promise<number>((resolve, reject) => {
        let buf = "";
        const timer = setTimeout(
          () => reject(new Error(`timed out waiting for child pid (${sig})`)),
          5_000,
        );
        helper.stdout.on("data", (chunk: Buffer) => {
          buf += chunk.toString("utf8");
          const line = buf.split("\n")[0]?.trim() ?? "";
          const parsed = Number(line);
          if (Number.isInteger(parsed) && parsed > 1) {
            clearTimeout(timer);
            resolve(parsed);
          }
        });
        helper.on("exit", (code) => {
          clearTimeout(timer);
          reject(new Error(`helper exited early with ${code} (${sig})`));
        });
      });
      helper.kill(sig);
      const dead = await waitForPidDead(childPid, 3_000);
      assert.equal(dead, true, `expected child PID ${childPid} to be torn down on ${sig}`);
    } finally {
      helper.kill("SIGKILL");
      if (childPid > 1) {
        killIfRunning(childPid);
      }
    }
  }
});

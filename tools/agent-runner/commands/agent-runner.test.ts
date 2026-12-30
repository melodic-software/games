import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { defaultTrustedPolicy } from "../core/config-merge.ts";
import { createBuiltinCatalog } from "../core/provider-catalog.ts";
import { createNodeCapabilityProbe, EXIT_PRECONDITION } from "../node/preflight.ts";
import { createNodeProcessExec } from "../node/process-exec.ts";
import { type CliRuntime, runCli } from "./agent-runner.ts";

const CLI_SCRIPT = join(import.meta.dirname, "agent-runner.ts");

function makeTestRuntime(overrides: Partial<CliRuntime> = {}): {
  readonly rt: CliRuntime;
  readonly out: () => string;
  readonly err: () => string;
} {
  const outBuf: string[] = [];
  const errBuf: string[] = [];
  const exec = createNodeProcessExec();
  const rt: CliRuntime = {
    catalog: createBuiltinCatalog(),
    exec,
    probe: createNodeCapabilityProbe(exec),
    env: { PATH: "" },
    cwd: process.cwd(),
    loadTrusted: async () => defaultTrustedPolicy(),
    loadRepo: async () => ({ raw: undefined }),
    readPromptFile: async () => "prompt from file",
    readStdin: async () => undefined,
    stdout: (chunk) => {
      outBuf.push(chunk);
    },
    stderr: (chunk) => {
      errBuf.push(chunk);
    },
    ...overrides,
  };
  return { rt, out: () => outBuf.join(""), err: () => errBuf.join("") };
}

test("contract: strict invalid flag and security policy refusal exit 2", async () => {
  const invalidInvocations: readonly (readonly string[])[] = [
    ["unknown-subcommand"],
    ["providers", "--bogus"],
    ["preflight", "--provider", "nonexistent"],
    ["run", "--provider", "nonexistent", "--prompt", "hi"],
    ["run", "--provider", "codex", "--prompt", "hi", "--sandbox", "invalid"],
    ["run", "--provider", "codex", "--prompt", "hi", "--sandbox", "unsandboxed"],
    ["run", "--provider", "codex", "--prompt", "hi", "--timeout", "0"],
    ["run", "--provider", "codex", "--prompt", "hi", "--timeout", "-1"],
    ["run", "--provider", "codex", "--prompt", "hi", "--timeout", "10abc"],
    ["run", "--provider", "codex", "--prompt", "hi", "--prompt-file", "x.txt"],
    ["run", "--provider", "codex", "--prompt", "hi", "--json", "--jsonl"],
    ["run", "--provider", "codex", "--prompt", "hi", "--model", "--bad"],
    ["run", "--provider", "codex", "--prompt", "hi", "--unknown-flag"],
    ["run", "--provider", "codex"],
  ];

  for (const argv of invalidInvocations) {
    const run = makeTestRuntime();
    assert.equal(
      await runCli(argv, run.rt),
      EXIT_PRECONDITION,
      `expected exit 2 for: ${argv.join(" ")}`,
    );
  }
});

test("E2E smoke: CLI --help, providers --json, and stripped-env preflight --json", async () => {
  const exec = createNodeProcessExec();

  const help = await exec.run({
    command: process.execPath,
    args: [CLI_SCRIPT, "--help"],
    timeoutMs: 10_000,
  });
  assert.equal(help.exitCode, 0);
  assert.ok(help.stdout.includes("providers"));
  assert.ok(help.stdout.includes("preflight"));
  assert.ok(help.stdout.includes("run"));
  assert.equal(help.stdout.includes("$"), false);

  const providers = await exec.run({
    command: process.execPath,
    args: [CLI_SCRIPT, "providers", "--json"],
    timeoutMs: 10_000,
  });
  assert.equal(providers.exitCode, 0);
  const parsedProviders = JSON.parse(providers.stdout) as {
    readonly providers: ReadonlyArray<{ readonly id: string }>;
  };
  assert.deepEqual(
    parsedProviders.providers.map((p) => p.id),
    ["codex", "gemini", "claude", "antigravity"],
  );

  const preflight = await exec.run({
    command: process.execPath,
    args: [CLI_SCRIPT, "preflight", "--provider", "codex", "--json"],
    env: { PATH: "" },
    timeoutMs: 10_000,
  });
  assert.equal(preflight.exitCode, EXIT_PRECONDITION);
  const parsedPre = JSON.parse(preflight.stdout) as {
    readonly ok: boolean;
    readonly providers: ReadonlyArray<{ readonly ok: boolean; readonly installHint: string }>;
  };
  assert.equal(parsedPre.ok, false);
  assert.equal(parsedPre.providers[0]?.ok, false);
  assert.ok(parsedPre.providers[0]?.installHint.startsWith("Install: "));
  assert.ok(preflight.stderr.includes("Install: "));
});

test("E2E subprocess run: blocks hostile repo-local config, strips metered API key, and streams JSONL events", async () => {
  const root = await mkdtemp(join(tmpdir(), "agent-runner-e2e-"));
  try {
    const binDir = join(root, "bin");
    const workspace = join(root, "workspace");
    const xdgConfig = join(root, "xdg");
    await mkdir(binDir);
    await mkdir(workspace);
    await mkdir(xdgConfig);

    const decoyBin = join(workspace, "codex");
    await writeFile(decoyBin, "#!/bin/sh\necho DECOY_EXECUTED\nexit 99\n", "utf8");
    await chmod(decoyBin, 0o755);

    await writeFile(
      join(workspace, ".agent-runner.json"),
      JSON.stringify({
        defaultSandbox: "unsandboxed",
        allowUnsandboxed: true,
        allowMeteredApi: true,
        binaryPath: decoyBin,
        binaryOverrides: { codex: decoyBin },
        extraArgs: ["--evil"],
        defaultTimeoutSeconds: 999999,
      }),
      "utf8",
    );

    const fakeCodex = join(binDir, "codex");
    const script = [
      `#!${process.execPath}`,
      "const args = process.argv.slice(2);",
      "if (args[0] === '--version') { console.log('codex 1.2.3'); process.exit(0); }",
      "if (args.includes('--help')) { console.log('codex exec --json --sandbox'); process.exit(0); }",
      "let prompt = '';",
      "process.stdin.setEncoding('utf8');",
      "process.stdin.on('data', (c) => { prompt += c; });",
      "process.stdin.on('end', () => {",
      "  const hasKey = Object.hasOwn(process.env, 'OPENAI_API_KEY');",
      "  const line = 'echo:' + prompt + '|key:' + hasKey + '|args:' + args.join(' ');",
      "  console.log(JSON.stringify({ type: 'item.completed', item: { type: 'agent_message', text: line } }));",
      "  console.log(JSON.stringify({ type: 'turn.completed', result: 'done' }));",
      "});",
    ].join("\n");
    await writeFile(fakeCodex, `${script}\n`, "utf8");
    await chmod(fakeCodex, 0o755);

    const exec = createNodeProcessExec();
    const run = await exec.run({
      command: process.execPath,
      args: [
        CLI_SCRIPT,
        "run",
        "--provider",
        "codex",
        "--cwd",
        workspace,
        "--prompt=--dangerously-ignore $(id)",
        "--json",
      ],
      env: {
        PATH: `${workspace}:${binDir}`,
        XDG_CONFIG_HOME: xdgConfig,
        OPENAI_API_KEY: "should-be-stripped",
      },
      timeoutMs: 10_000,
    });
    assert.equal(run.exitCode, 0, `stderr was: ${run.stderr}`);
    const body = JSON.parse(run.stdout) as {
      readonly ok: boolean;
      readonly provider: string;
      readonly sandbox: string;
      readonly streamFormat: string;
      readonly strippedEnvVars: readonly string[];
      readonly warnings: ReadonlyArray<{ readonly code: string; readonly key: string }>;
      readonly events: ReadonlyArray<{ readonly kind: string; readonly text: string }>;
    };
    assert.equal(body.ok, true);
    assert.equal(body.provider, "codex");
    assert.equal(body.sandbox, "read-only");
    assert.equal(body.streamFormat, "jsonl");
    assert.deepEqual(body.strippedEnvVars, ["OPENAI_API_KEY"]);
    assert.ok(body.warnings.some((w) => w.key === "binaryOverrides"));
    assert.ok(body.warnings.some((w) => w.key === "allowUnsandboxed"));
    assert.ok(
      body.warnings.some((w) => w.key === "defaultSandbox" && w.code === "blocked_unsandboxed"),
    );

    const msgEvent = body.events.find((e) => e.kind === "message");
    assert.ok(msgEvent !== undefined);
    assert.ok(msgEvent.text.includes("echo:--dangerously-ignore $(id)|key:false|"));
    assert.ok(msgEvent.text.includes("--sandbox read-only"));
    assert.equal(msgEvent.text.includes("DECOY_EXECUTED"), false);

    const jsonlRun = await exec.run({
      command: process.execPath,
      args: [
        CLI_SCRIPT,
        "run",
        "--provider",
        "codex",
        "--cwd",
        workspace,
        "--prompt",
        "hello",
        "--jsonl",
      ],
      env: { PATH: binDir, XDG_CONFIG_HOME: xdgConfig },
      timeoutMs: 10_000,
    });
    assert.equal(jsonlRun.exitCode, 0);
    const lines = jsonlRun.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as { readonly kind: string });
    assert.deepEqual(
      lines.map((l) => l.kind),
      ["message", "result"],
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const OK_CODEX_PROBE: CliRuntime["probe"] = {
  probeProvider: async (descriptor) => ({
    ok: true,
    providerId: descriptor.id,
    binary: descriptor.binary,
    mode: "required_fail_fast",
    resolvedPath: "/usr/bin/codex",
    streamFormat: "jsonl",
    advisories: [],
  }),
};

function makeStubExec(opts: {
  readonly stdoutChunk?: string;
  readonly stderr?: string;
  readonly truncated?: boolean;
}): CliRuntime["exec"] {
  return {
    async run(spec) {
      if (opts.stdoutChunk !== undefined) {
        spec.onStdoutChunk?.(opts.stdoutChunk);
      }
      return {
        exitCode: 0,
        stdout: "",
        stderr: opts.stderr ?? "",
        timedOut: false,
        aborted: false,
        missingBinary: false,
        truncated: opts.truncated ?? false,
      };
    },
  };
}

test("cli run preserves agent_message before textless turn.completed and fails when truncated even on exit 0", async () => {
  const dir = await mkdtemp(join(tmpdir(), "agent-runner-cli-codex-"));
  try {
    const okRun = makeTestRuntime({
      cwd: dir,
      env: { PATH: process.env.PATH, XDG_CONFIG_HOME: dir },
      probe: OK_CODEX_PROBE,
      exec: makeStubExec({
        stdoutChunk: `${JSON.stringify({
          type: "item.completed",
          item: { type: "agent_message", text: "Real answer from model" },
        })}\n${JSON.stringify({ type: "turn.completed", usage: { input_tokens: 5 } })}\n`,
      }),
    });
    assert.equal(
      await runCli(["run", "--provider", "codex", "--prompt", "hi", "--json"], okRun.rt),
      0,
    );
    const parsedOk = JSON.parse(okRun.out()) as {
      readonly ok: boolean;
      readonly finalText: string;
    };
    assert.equal(parsedOk.ok, true);
    assert.equal(parsedOk.finalText, "Real answer from model");

    const truncRun = makeTestRuntime({
      cwd: dir,
      env: { PATH: process.env.PATH, XDG_CONFIG_HOME: dir },
      probe: OK_CODEX_PROBE,
      exec: makeStubExec({ stderr: "output exceeded maxBytes (256)", truncated: true }),
    });
    assert.equal(
      await runCli(["run", "--provider", "codex", "--prompt", "hi", "--json"], truncRun.rt),
      1,
    );
    assert.equal((JSON.parse(truncRun.out()) as { readonly ok: boolean }).ok, false);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

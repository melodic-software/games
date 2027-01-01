import assert from "node:assert/strict";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { crc32, deflateRawSync } from "node:zlib";

import { defaultPolicy } from "../core/policy.ts";
import type {
  ChecksReadPort,
  LogArchivePort,
  ProcessOutcome,
  ProcessRunnerPort,
} from "../core/ports.ts";
import { createNodeProcessRunner, EXIT_PRECONDITION } from "../node/preflight.ts";
import { type CliRuntime, runCli } from "./failed-checks.ts";

const CLI_SCRIPT = join(import.meta.dirname, "failed-checks.ts");

function buildSingleEntryZip(name: string, text: string): Uint8Array {
  const nameBuf = Buffer.from(name, "utf8");
  const rawBuf = Buffer.from(text, "utf8");
  const packed = deflateRawSync(rawBuf);
  const crc = crc32(rawBuf) >>> 0;

  const lfh = Buffer.alloc(30);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt16LE(8, 8);
  lfh.writeUInt32LE(crc, 14);
  lfh.writeUInt32LE(packed.byteLength, 18);
  lfh.writeUInt32LE(rawBuf.byteLength, 22);
  lfh.writeUInt16LE(nameBuf.byteLength, 26);

  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(3 << 8, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt16LE(8, 10);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(packed.byteLength, 20);
  cd.writeUInt32LE(rawBuf.byteLength, 24);
  cd.writeUInt16LE(nameBuf.byteLength, 28);
  cd.writeUInt32LE((0o100644 << 16) >>> 0, 38);
  cd.writeUInt32LE(0, 42);

  const cdOffset = lfh.byteLength + nameBuf.byteLength + packed.byteLength;
  const cdSize = cd.byteLength + nameBuf.byteLength;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  const merged = Buffer.concat([lfh, nameBuf, packed, cd, nameBuf, eocd]);
  return new Uint8Array(merged.buffer, merged.byteOffset, merged.byteLength);
}

async function withFakeGhPath(fn: (ghDir: string) => Promise<void>): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "failed-checks-cli-"));
  try {
    const ghPath = join(dir, "gh");
    await writeFile(ghPath, "#!/bin/sh\nexit 0\n", "utf8");
    await chmod(ghPath, 0o755);
    await fn(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function makeRuntime(options: {
  readonly pathEnv: string;
  readonly checksRead?: Partial<ChecksReadPort>;
  readonly logArchive?: LogArchivePort;
}): { readonly rt: CliRuntime; readonly out: () => string; readonly err: () => string } {
  const stdoutBuf: string[] = [];
  const stderrBuf: string[] = [];

  const runner: ProcessRunnerPort = {
    async run(): Promise<ProcessOutcome> {
      return {
        exitCode: 0,
        stdout: "gh version 2.68.0\n",
        stdoutBytes: Buffer.from("gh version 2.68.0\n"),
        stderr: "",
        timedOut: false,
        missingBinary: false,
      };
    },
  };

  const defaultChecksRead: ChecksReadPort = {
    readPrHeadSha: async () => "abcdef1234567",
    listCheckRuns: async () => [
      {
        id: 501,
        name: "typecheck",
        status: "completed",
        conclusion: "failure",
        annotationsCount: 2,
      },
    ],
    listCheckAnnotations: async () => [
      {
        path: "src/index.ts",
        start_line: 14,
        end_line: 14,
        annotation_level: "failure",
        title: "TS2322",
        message: "Type number is not assignable to string",
      },
      {
        path: "src/index.ts",
        start_line: 2,
        end_line: 2,
        annotation_level: "notice",
        title: "Note",
        message: "Informational notice",
      },
    ],
    listRunJobs: async () => [
      { id: 77, name: "unit-tests", status: "completed", conclusion: "failure" },
    ],
    findLatestFailedRunId: async () => 8801,
    ...options.checksRead,
  };

  const rt: CliRuntime = {
    policy: defaultPolicy(),
    runner,
    env: { PATH: options.pathEnv },
    checksRead: defaultChecksRead,
    logArchive: options.logArchive ?? {
      downloadRunLogsZip: async () =>
        buildSingleEntryZip("unit-tests/1_Run.txt", "step 1\n##[error]test failed\n"),
    },
    stdout: (chunk) => {
      stdoutBuf.push(chunk);
    },
    stderr: (chunk) => {
      stderrBuf.push(chunk);
    },
  };
  return { rt, out: () => stdoutBuf.join(""), err: () => stderrBuf.join("") };
}

test("contract: missing gh fails fast exit 2 and valid preflight returns ok", async () => {
  const noGh = makeRuntime({ pathEnv: "" });
  assert.equal(await runCli(["preflight", "--json"], noGh.rt), EXIT_PRECONDITION);
  assert.ok(noGh.out().includes("Install:"));
  assert.ok(noGh.err().includes("Install:"));

  await withFakeGhPath(async (ghDir) => {
    const okRun = makeRuntime({ pathEnv: ghDir });
    assert.equal(await runCli(["preflight", "--json"], okRun.rt), 0);
    const parsed = JSON.parse(okRun.out()) as {
      readonly ok: boolean;
      readonly gh: { readonly ok: boolean; readonly version: string };
    };
    assert.equal(parsed.ok, true);
    assert.equal(parsed.gh.ok, true);
    assert.equal(parsed.gh.version, "2.68.0");
  });
});

test("contract: failed-logs, annotations JSONL/JSON, and strict invalid-flag exit 2 rejection", async () => {
  await withFakeGhPath(async (ghDir) => {
    const logsRun = makeRuntime({ pathEnv: ghDir });
    assert.equal(
      await runCli(
        ["failed-logs", "--repo", "acme/demo", "--pr", "15", "--tail", "1", "--json"],
        logsRun.rt,
      ),
      0,
    );
    const logsPayload = JSON.parse(logsRun.out()) as {
      readonly runId: number;
      readonly jobs: ReadonlyArray<{ readonly lines: readonly string[] }>;
    };
    assert.equal(logsPayload.runId, 8801);
    assert.deepEqual(logsPayload.jobs[0]?.lines, ["##[error]test failed"]);

    const annRun = makeRuntime({ pathEnv: ghDir });
    assert.equal(
      await runCli(
        [
          "annotations",
          "--repo",
          "acme/demo",
          "--sha",
          "abcdef1234",
          "--level",
          "failure",
          "--jsonl",
        ],
        annRun.rt,
      ),
      0,
    );
    const jsonlLines = annRun.out().trimEnd().split("\n");
    assert.equal(jsonlLines.length, 1);
    const firstAnn = JSON.parse(jsonlLines[0] ?? "{}") as {
      readonly level: string;
      readonly path: string;
    };
    assert.equal(firstAnn.level, "failure");
    assert.equal(firstAnn.path, "src/index.ts");

    const invalidCommands: readonly (readonly string[])[] = [
      ["watch", "--repo", "acme/demo", "--pr", "10"],
      ["failed-logs", "--repo", "bad-repo", "--run", "1"],
      ["failed-logs", "--repo", "acme/demo", "--run", "1", "--pr", "2"],
      ["failed-logs", "--repo", "acme/demo", "--run", "0"],
      ["failed-logs", "--repo", "acme/demo", "--run", "1", "--job", "abc"],
      ["failed-logs", "--repo", "acme/demo", "--run", "1", "--tail", "0"],
      ["failed-logs", "--repo", "acme/demo", "--run", "1", "--bogus-flag"],
      ["annotations", "--repo", "acme/demo", "--sha", "not-hex"],
      ["annotations", "--repo", "acme/demo", "--pr", "1", "--json", "--jsonl"],
      ["annotations", "--repo", "acme/demo", "--pr", "1", "--level", "critical"],
      ["unknown-subcommand"],
    ];
    for (const argv of invalidCommands) {
      const check = makeRuntime({ pathEnv: ghDir });
      assert.equal(
        await runCli(argv, check.rt),
        EXIT_PRECONDITION,
        `expected exit 2 for: ${argv.join(" ")}`,
      );
    }
  });
});

test("E2E smoke: CLI --help and stripped-env preflight --json", async () => {
  const runner = createNodeProcessRunner();

  const help = await runner.run({
    command: process.execPath,
    args: [CLI_SCRIPT, "--help"],
    timeoutMs: 10_000,
  });
  assert.equal(help.exitCode, 0);
  assert.ok(help.stdout.includes("failed-logs"));
  assert.ok(help.stdout.includes("annotations"));
  assert.equal(help.stdout.includes("watch"), false);
  assert.equal(help.stdout.includes("$"), false);

  const stripped = await runner.run({
    command: process.execPath,
    args: [CLI_SCRIPT, "preflight", "--json"],
    env: { PATH: "" },
    timeoutMs: 10_000,
  });
  assert.equal(stripped.exitCode, EXIT_PRECONDITION);
  const pre = JSON.parse(stripped.stdout) as {
    readonly ok: boolean;
    readonly gh: { readonly ok: boolean; readonly installHint: string };
  };
  assert.equal(pre.ok, false);
  assert.equal(pre.gh.ok, false);
  assert.ok(pre.gh.installHint.includes("Install:"));
  assert.ok(stripped.stderr.includes("Install:"));
});

test("regression: strict failed-logs handles missing failed runs, missing job ID, and zero failed jobs without downloading", async () => {
  await withFakeGhPath(async (ghDir) => {
    const noFailedRun = makeRuntime({
      pathEnv: ghDir,
      checksRead: { findLatestFailedRunId: async () => undefined },
    });
    assert.equal(
      await runCli(["failed-logs", "--repo", "acme/demo", "--pr", "15"], noFailedRun.rt),
      1,
    );
    assert.ok(noFailedRun.err().includes("no failed workflow runs"));

    const missingJob = makeRuntime({
      pathEnv: ghDir,
      checksRead: {
        listRunJobs: async () => [
          { id: 1, name: "ci", status: "completed", conclusion: "failure" },
        ],
      },
    });
    assert.equal(
      await runCli(
        ["failed-logs", "--repo", "acme/demo", "--run", "99", "--job", "2"],
        missingJob.rt,
      ),
      1,
    );
    assert.ok(missingJob.err().includes("job 2 not found"));

    let downloadCalls = 0;
    const noFailedJobs = makeRuntime({
      pathEnv: ghDir,
      checksRead: {
        listRunJobs: async () => [
          { id: 1, name: "ci", status: "completed", conclusion: "success" },
        ],
      },
      logArchive: {
        downloadRunLogsZip: async () => {
          downloadCalls += 1;
          return new Uint8Array(0);
        },
      },
    });
    assert.equal(
      await runCli(
        ["failed-logs", "--repo", "acme/demo", "--run", "99", "--json"],
        noFailedJobs.rt,
      ),
      0,
    );
    assert.equal(downloadCalls, 0);
    assert.deepEqual(
      (JSON.parse(noFailedJobs.out()) as { readonly jobs: readonly unknown[] }).jobs,
      [],
    );
  });
});

test("regression: stalled process-group child is terminated on timeout without 30s overrun", async () => {
  const runner = createNodeProcessRunner();
  const started = Date.now();
  const res = await runner.run({
    command: process.execPath,
    args: ["-e", "setInterval(() => {}, 1000)"],
    timeoutMs: 250,
  });
  const elapsedMs = Date.now() - started;
  assert.equal(res.timedOut, true);
  assert.ok(elapsedMs < 4_000, `expected quick termination, took ${elapsedMs}ms`);
});

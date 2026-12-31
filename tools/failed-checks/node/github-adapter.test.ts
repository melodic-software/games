import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  createDiskEtagCache,
  createFileCooldownLatch,
  DiagnosticError,
  type ExecPort,
} from "@melodic-software/github-cli/src";

import type { ProcessRunnerPort } from "../core/ports.ts";
import { createGitHubAdapter } from "./github-adapter.ts";

function httpOk(body: unknown, etag: string): string {
  return `HTTP/2.0 200 OK\r\netag: ${etag}\r\ncontent-type: application/json\r\n\r\n${JSON.stringify(body)}`;
}

function httpNotModified(etag: string): string {
  return `HTTP/2.0 304 Not Modified\r\netag: ${etag}\r\n\r\n`;
}

function mockRestPayload(path: string, hasIfNoneMatch: boolean): string | undefined {
  if (path === "/repos/acme/demo/pulls/42") {
    return hasIfNoneMatch
      ? httpNotModified('"pr-etag-1"')
      : httpOk(
          {
            number: 42,
            head: { sha: "abc1234567" },
          },
          '"pr-etag-1"',
        );
  }
  if (path.includes("/commits/abc1234567/check-runs")) {
    return hasIfNoneMatch
      ? httpNotModified('"checks-etag-1"')
      : httpOk(
          {
            check_runs: [
              {
                id: 10,
                name: "test",
                status: "completed",
                conclusion: "success",
                output: { annotations_count: 1 },
              },
            ],
          },
          '"checks-etag-1"',
        );
  }
  if (path.includes("/check-runs/10/annotations")) {
    return httpOk(
      [
        {
          path: "src/app.ts",
          start_line: 3,
          end_line: 3,
          annotation_level: "warning",
          message: "check me",
        },
      ],
      '"ann-etag-1"',
    );
  }
  if (path.includes("/actions/runs/500/jobs")) {
    return hasIfNoneMatch
      ? httpNotModified('"jobs-etag-1"')
      : httpOk(
          {
            jobs: [{ id: 77, name: "unit-tests", status: "completed", conclusion: "failure" }],
          },
          '"jobs-etag-1"',
        );
  }
  return undefined;
}

test("github-adapter: caches check GETs via disk ETag-304 cache and respects cooldown latch", async () => {
  const dir = await mkdtemp(join(tmpdir(), "failed-checks-adapter-"));
  try {
    const etagCache = createDiskEtagCache({ cacheDir: join(dir, "etags") });
    const cooldownLatch = createFileCooldownLatch({ filePath: join(dir, "cooldown.json") });
    let nowMs = 1_700_000_000_000;
    const seenArgs: string[][] = [];

    const exec: ExecPort = {
      async execFile(_cmd, args) {
        seenArgs.push([...args]);
        const path = args.find((a) => a.startsWith("/repos/")) ?? "";
        const hasIfNoneMatch = args.some((a) => a.toLowerCase().startsWith("if-none-match:"));
        const stdout = mockRestPayload(path, hasIfNoneMatch);
        return stdout === undefined
          ? { stdout: "", stderr: "HTTP 404 Not Found", exitCode: 1 }
          : { stdout, stderr: "", exitCode: 0 };
      },
    };

    const bundle = createGitHubAdapter({
      exec,
      etagCache,
      cooldownLatch,
      now: () => nowMs,
    });

    assert.equal(await bundle.checksRead.readPrHeadSha("acme/demo", 42), "abc1234567");
    assert.equal(await bundle.checksRead.readPrHeadSha("acme/demo", 42), "abc1234567");

    const runsFirst = await bundle.checksRead.listCheckRuns("acme/demo", "abc1234567");
    assert.equal(runsFirst.length, 1);
    assert.equal(runsFirst[0]?.annotationsCount, 1);
    const runsSecond = await bundle.checksRead.listCheckRuns("acme/demo", "abc1234567");
    assert.deepEqual(runsSecond, runsFirst);

    const jobsFirst = await bundle.checksRead.listRunJobs("acme/demo", 500);
    assert.equal(jobsFirst[0]?.name, "unit-tests");
    const jobsSecond = await bundle.checksRead.listRunJobs("acme/demo", 500);
    assert.deepEqual(jobsSecond, jobsFirst);

    const conditionalCalls = seenArgs.filter((a) =>
      a.some((token) => token.toLowerCase().startsWith("if-none-match:")),
    );
    assert.equal(conditionalCalls.length, 3);

    const anns = await bundle.checksRead.listCheckAnnotations("acme/demo", 10);
    assert.equal(anns.length, 1);

    await cooldownLatch.recordLimit(nowMs + 30_000, "HTTP 429 Retry-After", nowMs);
    const callsBefore = seenArgs.length;
    await assert.rejects(
      () => bundle.checksRead.readPrHeadSha("acme/demo", 42),
      (err: unknown) => err instanceof DiagnosticError && err.message.includes("cooldown active"),
    );
    assert.equal(seenArgs.length, callsBefore);
    nowMs += 31_000;
    assert.equal(await bundle.checksRead.readPrHeadSha("acme/demo", 42), "abc1234567");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("github-adapter: logArchive enforces maxArchiveBytes and findLatestFailedRunId filters failed runs", async () => {
  const fakeZip = new Uint8Array([0x50, 0x4b, 0x05, 0x06, 1, 2, 3, 4]);
  const runner: ProcessRunnerPort = {
    run: async (spec) => ({
      exitCode: 0,
      stdout: "",
      stdoutBytes: spec.args[1]?.includes("/runs/99/logs") ? fakeZip : new Uint8Array(0),
      stderr: "",
      timedOut: false,
      missingBinary: false,
    }),
  };
  const zipBundle = createGitHubAdapter({ processRunner: runner });
  const okBytes = await zipBundle.logArchive.downloadRunLogsZip("acme/demo", 99, 64);
  assert.deepEqual(okBytes, fakeZip);

  await assert.rejects(
    () => zipBundle.logArchive.downloadRunLogsZip("acme/demo", 99, 4),
    DiagnosticError,
  );

  const dir = await mkdtemp(join(tmpdir(), "failed-checks-runs-"));
  try {
    const exec: ExecPort = {
      async execFile(_cmd, args) {
        const path = args.find((a) => a.startsWith("/repos/")) ?? "";
        if (path === "/repos/acme/demo/pulls/12") {
          return {
            stdout: httpOk({ number: 12, head: { sha: "deadbeef1234" } }, '"e1"'),
            stderr: "",
            exitCode: 0,
          };
        }
        if (path.includes("/actions/runs?head_sha=deadbeef1234")) {
          return {
            stdout: httpOk(
              { workflow_runs: [{ id: 500, status: "completed", conclusion: "success" }] },
              '"e2"',
            ),
            stderr: "",
            exitCode: 0,
          };
        }
        return { stdout: "", stderr: "HTTP 404", exitCode: 1 };
      },
    };
    const bundle = createGitHubAdapter({
      exec,
      etagCache: createDiskEtagCache({ cacheDir: join(dir, "etags") }),
      cooldownLatch: createFileCooldownLatch({ filePath: join(dir, "cooldown.json") }),
    });
    assert.equal(await bundle.checksRead.findLatestFailedRunId("acme/demo", 12), undefined);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

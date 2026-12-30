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
            title: "Add feature",
            state: "open",
            merged: false,
            draft: false,
            mergeable_state: "clean",
            html_url: "https://github.com/acme/demo/pull/42",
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
                html_url: "https://github.com/acme/demo/runs/10",
                output: { annotations_count: 1 },
              },
            ],
          },
          '"checks-etag-1"',
        );
  }
  if (path.includes("/commits/abc1234567/status")) {
    return hasIfNoneMatch
      ? httpNotModified('"status-etag-1"')
      : httpOk({ state: "success", statuses: [] }, '"status-etag-1"');
  }
  if (path.includes("/pulls/42/reviews")) {
    return hasIfNoneMatch
      ? httpNotModified('"reviews-etag-1"')
      : httpOk([{ user: { login: "alice" }, state: "APPROVED" }], '"reviews-etag-1"');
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
  return undefined;
}

test("github-adapter: caches PR snapshot GETs via disk ETag-304 cache and respects cooldown latch", async () => {
  const dir = await mkdtemp(join(tmpdir(), "pr-monitor-adapter-"));
  try {
    const etagCache = createDiskEtagCache({ cacheDir: join(dir, "etags") });
    const cooldownLatch = createFileCooldownLatch({ filePath: join(dir, "cooldown.json") });
    let nowMs = 1_700_000_000_000;
    const seenArgs: string[][] = [];

    const exec: ExecPort = {
      async execFile(_cmd, args) {
        seenArgs.push([...args]);
        if (args.includes("graphql")) {
          return {
            stdout: JSON.stringify({
              data: {
                repository: {
                  pullRequest: {
                    mergeQueueEntry: null,
                    reviewThreads: { nodes: [] },
                  },
                },
              },
            }),
            stderr: "",
            exitCode: 0,
          };
        }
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

    const first = await bundle.prRead.readPrSnapshot("acme/demo", 42);
    assert.equal(first.number, 42);
    assert.equal(first.mergeState, "CLEAN");
    assert.equal(first.reviewDecision, "APPROVED");
    assert.equal(first.checks[0]?.state, "passed");

    const second = await bundle.prRead.readPrSnapshot("acme/demo", 42);
    assert.deepEqual(second, first);
    const conditionalCalls = seenArgs.filter((a) =>
      a.some((token) => token.toLowerCase().startsWith("if-none-match:")),
    );
    assert.equal(conditionalCalls.length, 4);

    const runs = await bundle.prRead.listCheckRuns("acme/demo", "abc1234567");
    assert.equal(runs.length, 1);
    assert.equal(runs[0]?.annotationsCount, 1);
    const anns = await bundle.prRead.listCheckAnnotations("acme/demo", 10);
    assert.equal(anns.length, 1);

    await cooldownLatch.recordLimit(nowMs + 30_000, "HTTP 429 Retry-After", nowMs);
    const callsBefore = seenArgs.length;
    await assert.rejects(
      () => bundle.prRead.readPrSnapshot("acme/demo", 42),
      (err: unknown) => err instanceof DiagnosticError && err.message.includes("cooldown active"),
    );
    assert.equal(seenArgs.length, callsBefore);
    nowMs += 31_000;
    const afterCooldown = await bundle.prRead.readPrSnapshot("acme/demo", 42);
    assert.equal(afterCooldown.number, 42);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("github-adapter: eventStream classifies preview-unavailable/403/404 and logArchive enforces maxArchiveBytes", async () => {
  const cases = [
    { stderr: "Event Streams preview not enabled", expected: true },
    { stderr: "gh: HTTP 403 Forbidden", expected: true },
    { stderr: "gh: HTTP 404 Not Found", expected: true },
    { stderr: "network reset by peer", expected: false },
  ];

  for (const item of cases) {
    const exec: ExecPort = {
      execFile: async () => ({ stdout: "", stderr: item.stderr, exitCode: 1 }),
    };
    const bundle = createGitHubAdapter({ exec });
    const res = await bundle.eventStream.listen({
      repository: "acme/demo",
      prNumber: 7,
      timeoutSeconds: 10,
    });
    assert.equal(res.kind, "unavailable");
    if (res.kind === "unavailable") {
      assert.equal(res.fallback, item.expected);
      if (item.expected) {
        assert.equal(res.advisory?.code, "preferred_unavailable");
        assert.ok(res.advisory?.installHint.includes("Install:"));
      }
    }
  }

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
  const bundle = createGitHubAdapter({ processRunner: runner });
  const okBytes = await bundle.logArchive.downloadRunLogsZip("acme/demo", 99, 64);
  assert.deepEqual(okBytes, fakeZip);

  await assert.rejects(
    () => bundle.logArchive.downloadRunLogsZip("acme/demo", 99, 4),
    DiagnosticError,
  );
});

test("github-adapter: findLatestFailedRunId returns undefined when all runs passed and listen bounds timeout strictly", async () => {
  const seenTimeouts: number[] = [];
  const exec: ExecPort = {
    async execFile(_cmd, args, opts) {
      seenTimeouts.push(opts.timeoutMs);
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
      return { stdout: "", stderr: "", exitCode: 8 };
    },
  };
  const bundle = createGitHubAdapter({ exec });
  const failedRunId = await bundle.prRead.findLatestFailedRunId("acme/demo", 12);
  assert.equal(failedRunId, undefined);

  const listened = await bundle.eventStream.listen({
    repository: "acme/demo",
    prNumber: 12,
    timeoutSeconds: 5,
  });
  assert.equal(listened.kind, "timeout");
  assert.equal(seenTimeouts.at(-1), 5_000);
});

test("github-adapter: includes commit statuses, unresolved review threads, and merge queue state", async () => {
  const exec: ExecPort = {
    async execFile(_cmd, args) {
      if (args.includes("graphql")) {
        return {
          stdout: JSON.stringify({
            data: {
              repository: {
                pullRequest: {
                  mergeQueueEntry: { id: "MQE_1" },
                  reviewThreads: {
                    nodes: [{ isResolved: false }, { isResolved: true }, { isResolved: false }],
                  },
                },
              },
            },
          }),
          stderr: "",
          exitCode: 0,
        };
      }
      const path = args.find((a) => a.startsWith("/repos/")) ?? "";
      if (path === "/repos/acme/demo/pulls/77") {
        return {
          stdout: httpOk(
            {
              number: 77,
              title: "Queued PR",
              state: "open",
              merged: false,
              draft: false,
              mergeable_state: "blocked",
              html_url: "https://github.com/acme/demo/pull/77",
              head: { sha: "cafebabe01" },
            },
            '"p77"',
          ),
          stderr: "",
          exitCode: 0,
        };
      }
      if (path.includes("/commits/cafebabe01/check-runs")) {
        return { stdout: httpOk({ check_runs: [] }, '"cr77"'), stderr: "", exitCode: 0 };
      }
      if (path.includes("/commits/cafebabe01/status")) {
        return {
          stdout: httpOk(
            {
              state: "pending",
              statuses: [
                {
                  id: 91,
                  context: "ci/external",
                  state: "pending",
                  target_url: "https://ci.example/91",
                },
                {
                  id: 92,
                  context: "ci/lint",
                  state: "failure",
                  target_url: "https://ci.example/92",
                },
              ],
            },
            '"st77"',
          ),
          stderr: "",
          exitCode: 0,
        };
      }
      if (path.includes("/pulls/77/reviews")) {
        return { stdout: httpOk([], '"rv77"'), stderr: "", exitCode: 0 };
      }
      return { stdout: "", stderr: "HTTP 404", exitCode: 1 };
    },
  };
  const dir = await mkdtemp(join(tmpdir(), "pr-monitor-status-gql-"));
  try {
    const bundle = createGitHubAdapter({
      exec,
      etagCache: createDiskEtagCache({ cacheDir: join(dir, "etags") }),
      cooldownLatch: createFileCooldownLatch({ filePath: join(dir, "latch.json") }),
    });
    const snap = await bundle.prRead.readPrSnapshot("acme/demo", 77);
    assert.equal(snap.isInMergeQueue, true);
    assert.equal(snap.unresolvedThreads, 2);
    assert.equal(snap.checks.length, 2);
    assert.equal(snap.checks.find((c) => c.name === "ci/external")?.state, "pending");
    assert.equal(snap.checks.find((c) => c.name === "ci/lint")?.state, "failed");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

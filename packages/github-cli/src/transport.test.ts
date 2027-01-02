import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";

import { createFileCooldownLatch } from "./cooldown-latch.ts";
import { DiagnosticError } from "./errors.ts";
import { createDiskEtagCache } from "./etag-cache.ts";
import { readResource } from "./http-response.ts";
import type { ExecPort } from "./ports.ts";
import { createGhRunner } from "./transport.ts";

type ExecResult = Awaited<ReturnType<ExecPort["execFile"]>>;

function httpResponse(
  status: number,
  headers: Record<string, string> = {},
  body = "",
  exitCode = status >= 200 && status < 300 ? 0 : 1,
): ExecResult {
  const lines = [`HTTP/2.0 ${status} X`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`)];
  return {
    stdout: `${lines.join("\r\n")}\r\n\r\n${body}`,
    stderr: status >= 200 && status < 300 ? "" : `gh: HTTP ${status}`,
    exitCode,
  };
}

describe("createGhRunner ETag-304 cache and cooldown latch integration", () => {
  it("preserves exact passthrough args when etagCache and cooldownLatch are omitted", async () => {
    const calls: string[][] = [];
    const runner = createGhRunner({
      exec: {
        async execFile(_cmd, args) {
          calls.push([...args]);
          return { stdout: '{"ok":true}', stderr: "", exitCode: 0 };
        },
      },
    });
    const out = await runner.runGh(["api", "/repos/acme/demo-app"]);
    assert.equal(out, '{"ok":true}');
    assert.deepEqual(calls, [["api", "/repos/acme/demo-app"]]);
  });

  it("answers a read whose cache entry cannot be written or removed", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-unwritable-"));
    try {
      const blocked = join(dir, "not-a-folder");
      await writeFile(blocked, "");
      const etagCache = createDiskEtagCache({ cacheDir: join(blocked, "etags") });
      const runner = createGhRunner({
        etagCache,
        exec: { execFile: async () => httpResponse(200, { ETag: '"v1"' }, '{"ok":true}') },
      });
      assert.equal(await runner.runGh(["api", "/repos/acme/demo-app"]), '{"ok":true}');
      await assert.doesNotReject(() => etagCache.delete("any"));
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("reports a timeout as such, without the command and its arguments", async () => {
    const runner = createGhRunner({
      defaultTimeoutMs: 50,
      exec: {
        async execFile() {
          return {
            stdout: "",
            stderr: "Command failed: gh api -f x=1",
            exitCode: 1,
            timedOut: true,
          };
        },
      },
    });
    await assert.rejects(() => runner.runGh(["api", "-f", "x=1"]), {
      message: "gh api failed: no answer within 50 ms",
    });
  });

  it("sends If-None-Match before positional args, serves cached payload on 304, and refreshes on 200", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-transport-etag-"));
    try {
      const etagCache = createDiskEtagCache({ cacheDir: dir });
      const calls: string[][] = [];
      const replies: ExecResult[] = [
        httpResponse(200, { ETag: 'W/"rev-1"' }, '{"id":1,"state":"open"}'),
        httpResponse(304, { ETag: 'W/"rev-1"' }, "", 1),
        httpResponse(200, { ETag: 'W/"rev-2"' }, '{"id":1,"state":"closed"}'),
        httpResponse(200, { ETag: 'W/"dd-1"' }, '{"id":2}'),
        httpResponse(304, {}, "", 0),
      ];
      let nowMs = 10_000;
      const runner = createGhRunner({
        etagCache,
        now: () => nowMs,
        exec: {
          async execFile(_cmd, args) {
            calls.push([...args]);
            const next = replies.shift();
            assert.ok(next, "unexpected execFile call");
            return next;
          },
        },
      });

      assert.equal(
        await runner.runGh(["api", "/repos/acme/demo-app/pulls/1"]),
        '{"id":1,"state":"open"}',
      );
      nowMs += 5_000;
      assert.equal(
        await runner.runGh(["api", "/repos/acme/demo-app/pulls/1"]),
        '{"id":1,"state":"open"}',
      );
      nowMs += 5_000;
      assert.equal(
        await runner.runGh(["api", "/repos/acme/demo-app/pulls/1"]),
        '{"id":1,"state":"closed"}',
      );
      assert.equal(await runner.runGh(["api", "--", "/repos/acme/demo-app/pulls/2"]), '{"id":2}');
      assert.equal(await runner.runGh(["api", "--", "/repos/acme/demo-app/pulls/2"]), '{"id":2}');

      assert.deepEqual(calls, [
        ["api", "--include", "/repos/acme/demo-app/pulls/1"],
        ["api", "--include", "-H", 'If-None-Match: W/"rev-1"', "/repos/acme/demo-app/pulls/1"],
        ["api", "--include", "-H", 'If-None-Match: W/"rev-1"', "/repos/acme/demo-app/pulls/1"],
        ["api", "--include", "--", "/repos/acme/demo-app/pulls/2"],
        ["api", "--include", "-H", 'If-None-Match: W/"dd-1"', "--", "/repos/acme/demo-app/pulls/2"],
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("bypasses ETag caching for attached mutating flags, GraphQL, silent/cache flags, and explicit If-None-Match", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-transport-bypass-"));
    try {
      const etagCache = createDiskEtagCache({ cacheDir: dir });
      const calls: string[][] = [];
      const runner = createGhRunner({
        etagCache,
        exec: {
          async execFile(_cmd, args) {
            calls.push([...args]);
            return { stdout: "{}", stderr: "", exitCode: 0 };
          },
        },
      });

      const uncacheable: readonly (readonly string[])[] = [
        ["api", "-X", "POST", "/repos/acme/demo-app/issues", "-f", "title=hi"],
        ["api", "-XPOST", "/repos/acme/demo-app/issues"],
        ["api", "-X=DELETE", "/repos/acme/demo-app/issues/1"],
        ["api", "-XPUT", "/repos/acme/demo-app/pulls/1/merge"],
        ["api", "-XPATCH", "/repos/acme/demo-app/pulls/1"],
        ["api", "-ftitle=hi", "/repos/acme/demo-app/issues"],
        ["api", "-Fnum=1", "/repos/acme/demo-app/issues"],
        ["api", '-HIf-None-Match: "a"', "/repos/acme/demo-app"],
        ["api", "--silent", "/repos/acme/demo-app"],
        ["api", "--cache=60s", "/repos/acme/demo-app"],
        ["api", "graphql", "-f", "query={viewer{login}}"],
        ["api", "/graphql"],
        ["api", "--", "/graphql"],
        ["api", "--paginate", "--slurp", "/repos/acme/demo-app/issues"],
      ];
      for (const args of uncacheable) {
        await runner.runGh(args);
      }
      assert.deepEqual(calls, uncacheable);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("isolates disk ETag cache entries across authScope values", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-transport-scope-"));
    try {
      const etagCache = createDiskEtagCache({ cacheDir: dir });
      const callsA: string[][] = [];
      const callsB: string[][] = [];
      const runnerA = createGhRunner({
        etagCache,
        authScope: "host-a:user-1",
        exec: {
          async execFile(_cmd, args) {
            callsA.push([...args]);
            return httpResponse(200, { ETag: '"scope-a"' }, '{"user":"a"}');
          },
        },
      });
      const runnerB = createGhRunner({
        etagCache,
        authScope: "host-b:user-2",
        exec: {
          async execFile(_cmd, args) {
            callsB.push([...args]);
            return httpResponse(200, { ETag: '"scope-b"' }, '{"user":"b"}');
          },
        },
      });

      assert.equal(await runnerA.runGh(["api", "/user"]), '{"user":"a"}');
      assert.equal(await runnerB.runGh(["api", "/user"]), '{"user":"b"}');
      assert.deepEqual(callsA, [["api", "--include", "/user"]]);
      assert.deepEqual(callsB, [["api", "--include", "/user"]]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("strips headers on 204/202, fails cleanly on 304 miss, and evicts stale cache when 200 omits ETag", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-transport-edge-"));
    try {
      const etagCache = createDiskEtagCache({ cacheDir: dir });
      const calls: string[][] = [];
      const replies: ExecResult[] = [
        httpResponse(204, {}, "", 0),
        httpResponse(202, {}, '{"queued":true}', 0),
        httpResponse(304, {}, "", 0),
        httpResponse(200, { ETag: '"v1"' }, '{"v":1}', 0),
        httpResponse(200, {}, '{"v":2}', 0),
        httpResponse(200, {}, '{"v":3}', 0),
      ];
      const runner = createGhRunner({
        etagCache,
        exec: {
          async execFile(_cmd, args) {
            calls.push([...args]);
            const next = replies.shift();
            assert.ok(next);
            return next;
          },
        },
      });

      assert.equal(await runner.runGh(["api", "/repos/acme/empty"]), "");
      assert.equal(await runner.runGh(["api", "/repos/acme/accepted"]), '{"queued":true}');
      await assert.rejects(
        () => runner.runGh(["api", "/repos/acme/miss"]),
        (err: unknown) =>
          err instanceof DiagnosticError &&
          err.code === "UPSTREAM_FAILED" &&
          /HTTP 304/.test(err.message),
      );
      assert.equal(await runner.runGh(["api", "/repos/acme/no-etag"]), '{"v":1}');
      assert.equal(await runner.runGh(["api", "/repos/acme/no-etag"]), '{"v":2}');
      assert.equal(await runner.runGh(["api", "/repos/acme/no-etag"]), '{"v":3}');
      assert.deepEqual(calls.slice(-3), [
        ["api", "--include", "/repos/acme/no-etag"],
        ["api", "--include", "-H", 'If-None-Match: "v1"', "/repos/acme/no-etag"],
        ["api", "--include", "/repos/acme/no-etag"],
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("activates cross-runner cooldown latch, honors AbortSignal first, and resumes after expiry", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-transport-latch-"));
    try {
      const latchPath = join(dir, "cooldown.json");
      const latchA = createFileCooldownLatch({ filePath: latchPath });
      const latchB = createFileCooldownLatch({ filePath: latchPath });
      const etagCache = createDiskEtagCache({ cacheDir: join(dir, "etags") });
      let nowMs = 1_000_000;
      let execCount = 0;

      const runnerA = createGhRunner({
        etagCache,
        cooldownLatch: latchA,
        now: () => nowMs,
        exec: {
          async execFile() {
            execCount += 1;
            return httpResponse(429, { "Retry-After": "90" }, "Too Many Requests");
          },
        },
      });

      await assert.rejects(
        () => runnerA.runGh(["api", "/repos/acme/demo-app"]),
        (err: unknown) => err instanceof DiagnosticError && err.code === "UPSTREAM_FAILED",
      );
      assert.equal(execCount, 1);

      let runnerBExecCount = 0;
      const runnerB = createGhRunner({
        etagCache,
        cooldownLatch: latchB,
        now: () => nowMs,
        exec: {
          async execFile() {
            runnerBExecCount += 1;
            return httpResponse(200, { ETag: '"fresh"' }, '{"ok":true}');
          },
        },
      });

      nowMs += 30_000;
      await assert.rejects(
        () => runnerB.runGh(["api", "/repos/acme/demo-app"], { signal: AbortSignal.abort() }),
        (err: unknown) => err instanceof DiagnosticError && err.code === "ABORTED",
      );
      await assert.rejects(
        () => runnerB.runGh(["api", "/repos/acme/demo-app"]),
        (err: unknown) =>
          err instanceof DiagnosticError &&
          err.code === "UPSTREAM_FAILED" &&
          err.noEffect === true &&
          /cooldown active/i.test(err.message),
      );
      assert.equal(runnerBExecCount, 0);

      nowMs += 60_000;
      const recovered = await runnerB.runGh(["api", "/repos/acme/demo-app"]);
      assert.equal(recovered, '{"ok":true}');
      assert.equal(runnerBExecCount, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("handles HTTP-date Retry-After, clamping, untimed recording, and AbortSignal in readResource", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-read-resource-latch-"));
    try {
      const maxCooldownMs = 300_000;
      const latch = createFileCooldownLatch({
        filePath: join(dir, "cooldown.json"),
        maxCooldownMs,
      });
      let nowMs = Date.parse("2026-06-01T12:00:00Z");
      const httpDate = "Mon, 01 Jun 2026 12:10:00 GMT";
      let calls = 0;
      const replies: ExecResult[] = [
        httpResponse(429, { "Retry-After": httpDate }, "Too Many Requests"),
        httpResponse(403, {}, "You have exceeded a secondary rate limit"),
      ];
      const runner = createGhRunner({
        cooldownLatch: latch,
        now: () => nowMs,
        exec: {
          async execFile() {
            calls += 1;
            const next = replies.shift();
            assert.ok(next);
            return next;
          },
        },
      });

      const first = await readResource(runner, ["api", "--include", "/repos/acme/demo-app"], {
        now: () => nowMs,
        deadlineMs: nowMs + 900_000,
      });
      assert.equal(first.kind, "limited");
      assert.equal(first.resumeAtMs, nowMs + maxCooldownMs);
      assert.equal(calls, 1);

      await assert.rejects(
        () =>
          readResource(runner, ["api", "--include", "/repos/acme/demo-app"], {
            now: () => nowMs,
            deadlineMs: nowMs + 900_000,
            signal: AbortSignal.abort(),
          }),
        (err: unknown) => err instanceof DiagnosticError && err.code === "ABORTED",
      );

      nowMs += maxCooldownMs;
      const untimed = await readResource(runner, ["api", "--include", "/repos/acme/demo-app"], {
        now: () => nowMs,
        deadlineMs: nowMs + 900_000,
      });
      assert.equal(untimed.kind, "limited");
      assert.equal(untimed.resumeAtMs, nowMs + 60_000);
      assert.equal(calls, 2);

      const cachedLimit = await readResource(runner, ["api", "--include", "/repos/acme/demo-app"], {
        now: () => nowMs + 5_000,
        deadlineMs: nowMs + 900_000,
      });
      assert.equal(cachedLimit.kind, "limited");
      assert.equal(cachedLimit.resumeAtMs, nowMs + 60_000);
      assert.equal(calls, 2);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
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
  exitCode = status === 200 ? 0 : 1,
): ExecResult {
  const lines = [`HTTP/2.0 ${status} X`, ...Object.entries(headers).map(([k, v]) => `${k}: ${v}`)];
  return {
    stdout: `${lines.join("\r\n")}\r\n\r\n${body}`,
    stderr: status === 200 ? "" : `gh: HTTP ${status}`,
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

  it("sends If-None-Match on GET requests, serves cached payload on HTTP 304, and refreshes on 200", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-transport-etag-"));
    try {
      const etagCache = createDiskEtagCache({ cacheDir: dir });
      const calls: string[][] = [];
      const replies: ExecResult[] = [
        httpResponse(200, { ETag: 'W/"rev-1"' }, '{"id":1,"state":"open"}'),
        httpResponse(304, { ETag: 'W/"rev-1"' }, "", 1),
        httpResponse(200, { ETag: 'W/"rev-2"' }, '{"id":1,"state":"closed"}'),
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

      const first = await runner.runGh(["api", "/repos/acme/demo-app/pulls/1"]);
      assert.equal(first, '{"id":1,"state":"open"}');

      nowMs += 5_000;
      const second = await runner.runGh(["api", "/repos/acme/demo-app/pulls/1"]);
      assert.equal(second, '{"id":1,"state":"open"}');

      nowMs += 5_000;
      const third = await runner.runGh(["api", "/repos/acme/demo-app/pulls/1"]);
      assert.equal(third, '{"id":1,"state":"closed"}');

      assert.deepEqual(calls, [
        ["api", "--include", "/repos/acme/demo-app/pulls/1"],
        ["api", "--include", "/repos/acme/demo-app/pulls/1", "-H", 'If-None-Match: W/"rev-1"'],
        ["api", "--include", "/repos/acme/demo-app/pulls/1", "-H", 'If-None-Match: W/"rev-1"'],
      ]);

      const cached = await etagCache.get(["api", "/repos/acme/demo-app/pulls/1"].join("\0"));
      assert.equal(cached?.etag, 'W/"rev-2"');
      assert.equal(cached?.body, '{"id":1,"state":"closed"}');
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("bypasses ETag caching for mutations, GraphQL, and paginated requests", async () => {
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

      await runner.runGh(["api", "-X", "POST", "/repos/acme/demo-app/issues", "-f", "title=hi"]);
      await runner.runGh(["api", "graphql", "-f", "query={viewer{login}}"]);
      await runner.runGh(["api", "--paginate", "--slurp", "/repos/acme/demo-app/issues"]);

      assert.deepEqual(calls, [
        ["api", "-X", "POST", "/repos/acme/demo-app/issues", "-f", "title=hi"],
        ["api", "graphql", "-f", "query={viewer{login}}"],
        ["api", "--paginate", "--slurp", "/repos/acme/demo-app/issues"],
      ]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("activates cross-runner cooldown latch on HTTP 429/403 and fails fast until expiry", async () => {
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

  it("shares cooldownLatch state with readResource", async () => {
    const dir = await mkdtemp(join(tmpdir(), "github-cli-read-resource-latch-"));
    try {
      const latch = createFileCooldownLatch({ filePath: join(dir, "cooldown.json") });
      let nowMs = 2_000_000;
      let calls = 0;
      const runner = createGhRunner({
        cooldownLatch: latch,
        now: () => nowMs,
        exec: {
          async execFile() {
            calls += 1;
            return httpResponse(403, {
              "X-RateLimit-Remaining": "0",
              "X-RateLimit-Reset": String(Math.floor((nowMs + 120_000) / 1000)),
            });
          },
        },
      });

      const first = await readResource(runner, ["api", "--include", "/repos/acme/demo-app"], {
        now: () => nowMs,
        deadlineMs: nowMs + 300_000,
      });
      assert.equal(first.kind, "limited");
      assert.equal(first.resumeAtMs, nowMs + 120_000);
      assert.equal(calls, 1);

      nowMs += 10_000;
      const second = await readResource(runner, ["api", "--include", "/repos/acme/demo-app"], {
        now: () => nowMs,
        deadlineMs: nowMs + 300_000,
      });
      assert.equal(second.kind, "limited");
      assert.equal(second.resumeAtMs, 2_120_000);
      assert.equal(calls, 1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

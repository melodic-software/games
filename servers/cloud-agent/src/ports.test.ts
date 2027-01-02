import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DiagnosticError, type ExecPort, nodeExecPort } from "@melodic-software/github-cli";

import { createHttpConsolePort } from "./console-port.ts";
import { isConsoleUnreachableError } from "./errors.ts";
import { createGhGitHubPort } from "./github-port.ts";
import type { FetchPort } from "./port-types.ts";

describe("createGhGitHubPort", () => {
  it("dispatches workflows with return_run_details=true and parses run metadata", async () => {
    const calls: { command: string; args: readonly string[] }[] = [];
    const exec: ExecPort = {
      async execFile(command, args) {
        calls.push({ command, args });
        return {
          stdout: JSON.stringify({
            workflow_run_id: 551234,
            run_url: "https://api.github.com/repos/acme/demo-app/actions/runs/551234",
            html_url: "https://github.com/acme/demo-app/actions/runs/551234",
          }),
          stderr: "",
          exitCode: 0,
        };
      },
    };
    const port = createGhGitHubPort({ exec });
    const res = await port.dispatchWorkflow({
      repository: "acme/demo-app",
      workflow: "on-ad-hoc-agent.yml",
      ref: "main",
      inputs: { prompt: "@/srv/notes.txt" },
    });
    assert.equal(res.workflowRunId, 551234);
    assert.equal(res.via, "github");
    assert.ok(calls[0]?.args.includes("return_run_details=true"));
    const args = calls[0]?.args ?? [];
    const rawFieldFlag = "-f";
    assert.equal(args[args.indexOf("inputs[prompt]=@/srv/notes.txt") - 1], rawFieldFlag);
  });

  describe("dispatch failures", () => {
    const forgedAnswer = "Command failed: gh api -f inputs[task]=x\ngh: Not Found (HTTP 404)";
    const cases = [
      { name: "a 4xx answer", result: { stderr: "gh: Bad input (HTTP 422)\n" }, noEffect: true },
      { name: "a 4xx answer without a text", result: { stderr: "gh: HTTP 403" }, noEffect: true },
      { name: "a missing login", result: { exitCode: 4 }, noEffect: true },
      { name: "a gh that never started", result: { notStarted: true }, noEffect: true },
      { name: "a 5xx answer", result: { stderr: "gh: Bad Gateway (HTTP 502)" }, noEffect: false },
      {
        name: "a timeout whose text repeats a task that quotes a 4xx answer",
        result: { stderr: forgedAnswer, timedOut: true },
        noEffect: false,
      },
      { name: "a lost connection", result: { stderr: "unexpected EOF" }, noEffect: false },
      { name: "a malformed answer", result: { exitCode: 0, stdout: "<html>" }, noEffect: false },
    ];
    for (const { name, result, noEffect } of cases) {
      it(`reports ${name} as ${noEffect ? "certainly without effect" : "unclear"}`, async () => {
        const port = createGhGitHubPort({
          exec: { execFile: async () => ({ stdout: "", stderr: "", exitCode: 1, ...result }) },
        });
        await assert.rejects(
          () =>
            port.dispatchWorkflow({
              repository: "acme/demo-app",
              workflow: "agent.yml",
              ref: "main",
              inputs: {},
            }),
          (err: unknown) => err instanceof DiagnosticError && Boolean(err.noEffect) === noEffect,
        );
      });
    }

    it("tells a program that never started from one that was stopped", async () => {
      const missing = await nodeExecPort.execFile("/nonexistent/gh", [], { timeoutMs: 1_000 });
      assert.equal(missing.notStarted, true);
      const wait = ["-e", "setTimeout(() => {}, 60_000)"];
      const stopped = await nodeExecPort.execFile(process.execPath, wait, { timeoutMs: 50 });
      assert.equal(stopped.timedOut, true);
      assert.equal(Boolean(stopped.notStarted), false);
    });
  });

  it("resolves repository metadata via gh api and fails closed on missing id or mismatched full_name", async () => {
    const port = createGhGitHubPort({
      exec: {
        async execFile(_cmd, args) {
          const endpoint = args.at(-1) ?? "";
          if (endpoint === "/repos/acme/lib-a") {
            return {
              stdout: JSON.stringify({
                id: 99123,
                full_name: "acme/lib-a",
                private: true,
                visibility: "private",
              }),
              stderr: "",
              exitCode: 0,
            };
          }
          if (endpoint === "/repos/acme/renamed") {
            return {
              stdout: JSON.stringify({
                id: 99124,
                full_name: "acme/other-repo",
                private: true,
                visibility: "private",
              }),
              stderr: "",
              exitCode: 0,
            };
          }
          return { stdout: "{}", stderr: "", exitCode: 0 };
        },
      },
    });
    const meta = await port.getRepositoryMetadata({ repository: "acme/lib-a" });
    assert.deepEqual(meta, { id: 99123, visibility: "private", isPrivate: true });

    await assert.rejects(
      () => port.getRepositoryMetadata({ repository: "acme/renamed" }),
      (err: unknown) => err instanceof DiagnosticError && err.code === "UPSTREAM_FAILED",
    );
    await assert.rejects(
      () => port.getRepositoryMetadata({ repository: "acme/missing-id" }),
      (err: unknown) => err instanceof DiagnosticError && err.code === "UPSTREAM_FAILED",
    );
  });

  describe("reads for the placement policy", () => {
    const portReturning = (result: { stdout?: string; stderr?: string; exitCode?: number }) => {
      const calls: (readonly string[])[] = [];
      const port = createGhGitHubPort({
        exec: {
          async execFile(_command, args) {
            calls.push(args);
            return { stdout: "", stderr: "", exitCode: 0, ...result };
          },
        },
      });
      return { port, calls };
    };
    const workflow = { repository: "acme/demo-app", workflow: "agent.yml" };

    it("reads the API budget from response headers, also when GitHub refuses the call", async () => {
      const answer = (status: string, remaining: number) =>
        `HTTP/2.0 ${status}\r\nX-Ratelimit-Remaining: ${remaining}\r\nX-Ratelimit-Reset: 1893456000\r\n\r\n{}`;
      const resetsAt = "2030-01-01T00:00:00.000Z";
      const open = portReturning({ stdout: answer("200 OK", 12) });
      assert.deepEqual(await open.port.getApiBudget(), { remaining: 12, resetsAt });
      assert.deepEqual(open.calls, [["api", "--include", "/user"]]);
      const usedUp = portReturning({ stdout: answer("403 Forbidden", 0), exitCode: 1 });
      assert.deepEqual(await usedUp.port.getApiBudget(), { remaining: 0, resetsAt });
      await assert.rejects(() => portReturning({ stdout: "{}" }).port.getApiBudget());
    });

    it("reads each rate limit from the headers of an answer that counts against it", async () => {
      const calls: string[] = [];
      const port = createGhGitHubPort({
        exec: {
          async execFile(_command, args) {
            const endpoint = args[2] ?? "";
            calls.push(endpoint);
            const [remaining, reset] =
              endpoint === "graphql" ? [0, 1_893_459_600] : [4_999, 1_893_456_000];
            const stdout = `HTTP/2.0 200 OK\r\nX-Ratelimit-Remaining: ${remaining}\r\nX-Ratelimit-Reset: ${reset}\r\n\r\n{}`;
            return { stdout, stderr: "", exitCode: 0 };
          },
        },
      });
      assert.deepEqual(await port.getRateLimits(), {
        rest: { remaining: 4_999, resetsAt: "2030-01-01T00:00:00.000Z" },
        graphql: { remaining: 0, resetsAt: "2030-01-01T01:00:00.000Z" },
      });
      assert.deepEqual(calls, ["/user", "graphql"]);
      await assert.rejects(() => portReturning({ stdout: "{}" }).port.getRateLimits());
    });

    it("lists the ID and status of recent runs", async () => {
      const { port, calls } = portReturning({
        stdout: JSON.stringify({ workflow_runs: [{ id: 7, status: "queued", name: "Agent" }, {}] }),
      });
      assert.deepEqual(await port.listRecentRuns(workflow), [
        { id: 7, status: "queued", title: "Agent" },
        { id: undefined, status: "" },
      ]);
      assert.deepEqual(calls, [
        [
          "api",
          "/repos/acme/demo-app/actions/workflows/agent.yml/runs?per_page=30&exclude_pull_requests=true",
        ],
      ]);
    });

    it("tells a missing workflow from a failed read", async () => {
      const failing = (stderr: string) => portReturning({ stderr, exitCode: 1 }).port;
      assert.equal(await failing("gh: Not Found (HTTP 404)").listRecentRuns(workflow), undefined);
      await assert.rejects(() => failing("gh: HTTP 502").listRecentRuns(workflow), /HTTP 502/);
      await assert.rejects(() => portReturning({ stdout: "{}" }).port.listRecentRuns(workflow));
    });
  });

  it("links native GitHub Sub-Issues and surfaces GraphQL pageInfo truncation flags", async () => {
    const exec: ExecPort = {
      async execFile(_cmd, args) {
        const joined = args.join(" ");
        if (joined.includes("pageInfo")) {
          return {
            stdout: JSON.stringify({
              data: {
                repository: {
                  issue: {
                    number: 10,
                    title: "Parent",
                    state: "OPEN",
                    url: "https://github.com/acme/demo-app/issues/10",
                    labels: { pageInfo: { hasNextPage: true }, nodes: [{ name: "a" }] },
                    subIssues: {
                      pageInfo: { hasNextPage: true },
                      nodes: [{ number: 11, title: "Child", state: "OPEN" }],
                    },
                  },
                },
              },
            }),
            stderr: "",
            exitCode: 0,
          };
        }
        return {
          stdout: JSON.stringify({ data: { repository: { issue: { id: "I_1" } } } }),
          stderr: "",
          exitCode: 0,
        };
      },
    };
    const port = createGhGitHubPort({ exec });
    const status = await port.getIssueStatus({ repository: "acme/demo-app", issueNumber: 10 });
    assert.equal(status.labelsTruncated, true);
    assert.equal(status.subIssuesTruncated, true);
    assert.equal(status.subIssues[0]?.number, 11);
  });

  it("paginates workflow run jobs via gh api --paginate --slurp", async () => {
    const exec: ExecPort = {
      async execFile(_cmd, args) {
        const url = args.at(-1) ?? "";
        if (url.includes("/jobs")) {
          assert.ok(args.includes("--paginate"));
          assert.ok(args.includes("--slurp"));
          return {
            stdout: JSON.stringify([
              { jobs: [{ name: "j1", status: "completed", conclusion: "success" }] },
              { jobs: [{ name: "j2", status: "completed", conclusion: "success" }] },
            ]),
            stderr: "",
            exitCode: 0,
          };
        }
        return {
          stdout: JSON.stringify({
            id: 55,
            name: "Agent",
            status: "completed",
            conclusion: "success",
            html_url: "https://github.com/acme/demo-app/actions/runs/55",
          }),
          stderr: "",
          exitCode: 0,
        };
      },
    };
    const port = createGhGitHubPort({ exec });
    const runStatus = await port.getRunStatus({ repository: "acme/demo-app", runId: 55 });
    assert.deepEqual(
      runStatus.jobs.map((j) => j.name),
      ["j1", "j2"],
    );
  });

  it("wraps malformed external JSON into structured UPSTREAM_FAILED errors without echoing raw payload fragments", async () => {
    const secretFragment = "ghp_secret_payload_leak_check";
    const isUpstreamJsonFailure = (err: unknown): boolean =>
      err instanceof DiagnosticError &&
      err.code === "UPSTREAM_FAILED" &&
      /Malformed JSON/i.test(err.message) &&
      !err.message.includes(secretFragment);

    const malformedPort = createGhGitHubPort({
      exec: {
        async execFile() {
          return { stdout: `{"token":"${secretFragment}"`, stderr: "", exitCode: 0 };
        },
      },
    });

    await assert.rejects(
      () => malformedPort.getPrStatus({ repository: "acme/demo-app", prNumber: 1 }),
      isUpstreamJsonFailure,
    );
  });
});

describe("createHttpConsolePort", () => {
  it("trims the end of a base URL in linear time", async () => {
    const requestedUrls: string[] = [];
    const fetchImpl: FetchPort = async (url) => {
      requestedUrls.push(url);
      return Response.json({ csrfToken: "tok" });
    };
    const cancelAt = (baseUrl: string) =>
      createHttpConsolePort({ baseUrl, fetchImpl }).cancelRun({
        repository: "acme/demo-app",
        runId: 888,
      });
    await cancelAt("http://127.0.0.1:43110//");
    assert.equal(requestedUrls[0], "http://127.0.0.1:43110/api/session");

    const manySlashes = "/".repeat(100_000);
    const startedAt = performance.now();
    createHttpConsolePort({ baseUrl: `http://127.0.0.1${manySlashes}x`, fetchImpl });
    assert.ok(performance.now() - startedAt < 1_000);
  });

  it("negotiates CSRF token from /api/session and sends it with a dispatch", async () => {
    const requests: { url: string; token: string | null }[] = [];
    const fetchImpl: FetchPort = async (url, init) => {
      const headers = new Headers(init?.headers);
      requests.push({ url, token: headers.get("x-console-token") });
      if (url.endsWith("/api/session")) {
        return new Response(JSON.stringify({ csrfToken: "csrf-test-token" }), { status: 200 });
      }
      if (url.endsWith("/api/hil/dispatch")) {
        return new Response(JSON.stringify({ workflowRunId: 888 }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    };

    const consolePort = createHttpConsolePort({ baseUrl: "http://127.0.0.1:43110", fetchImpl });
    const dispatched = await consolePort.dispatchWorkflow({
      repository: "acme/demo-app",
      workflow: "on-ad-hoc-agent.yml",
      ref: "main",
      inputs: {},
    });
    assert.equal(dispatched.workflowRunId, 888);
    assert.equal(dispatched.via, "console");

    assert.equal(requests[1]?.token, "csrf-test-token");
  });

  describe("dispatch failures", () => {
    const session = () => Response.json({ csrfToken: "tok" });
    const failWith = (error: Error) => () => Promise.reject(error);
    const refused = Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("refused"), { code: "ECONNREFUSED" }),
    });
    const cases = [
      {
        name: "a failed session",
        session: () => new Response("", { status: 500 }),
        noEffect: true,
      },
      { name: "a lost session", session: failWith(new TypeError("reset")), noEffect: true },
      { name: "a refused connection", session: failWith(refused), noEffect: true, fallsBack: true },
      { name: "a 4xx answer", dispatch: () => new Response("", { status: 400 }), noEffect: true },
      { name: "a 5xx answer", dispatch: () => new Response("", { status: 500 }) },
      { name: "a malformed answer", dispatch: () => new Response("<html>") },
      { name: "a timeout", dispatch: failWith(new DOMException("late", "TimeoutError")) },
      { name: "a lost connection", dispatch: failWith(new TypeError("reset")) },
    ];
    for (const { name, noEffect = false, fallsBack = false, ...answers } of cases) {
      it(`reports ${name} as ${noEffect ? "certainly without effect" : "unclear"}`, async () => {
        const port = createHttpConsolePort({
          baseUrl: "http://127.0.0.1:43110",
          fetchImpl: async (url) =>
            url.endsWith("/api/session")
              ? (answers.session ?? session)()
              : (answers.dispatch ?? session)(),
        });
        await assert.rejects(
          () =>
            port.dispatchWorkflow({
              repository: "acme/demo-app",
              workflow: "agent.yml",
              ref: "main",
              inputs: {},
            }),
          (err: unknown) => {
            assert.equal(err instanceof DiagnosticError && Boolean(err.noEffect), noEffect);
            assert.equal(isConsoleUnreachableError(err), fallsBack);
            return true;
          },
        );
      });
    }
  });

  it("attaches AbortSignal.timeout to every console request and aborts hung calls", async () => {
    const seenSignals: Array<{ readonly url: string; readonly hasSignal: boolean }> = [];
    const fetchImpl: FetchPort = async (url, init) => {
      seenSignals.push({ url, hasSignal: init?.signal instanceof AbortSignal });
      if (url.endsWith("/api/session")) {
        return new Response(JSON.stringify({ csrfToken: "tok" }), { status: 200 });
      }
      if (url.endsWith("/api/hil/dispatch")) {
        return new Response(JSON.stringify({ workflowRunId: 1 }), { status: 200 });
      }
      return new Response("{}", { status: 200 });
    };

    const consolePort = createHttpConsolePort({
      baseUrl: "http://127.0.0.1:43110",
      fetchImpl,
      defaultTimeoutMs: 5_000,
    });
    await consolePort.dispatchWorkflow({
      repository: "acme/demo-app",
      workflow: "ci.yml",
      ref: "main",
      inputs: {},
    });
    await consolePort.cancelRun({ repository: "acme/demo-app", runId: 1 });
    await consolePort.deleteRun({ repository: "acme/demo-app", runId: 1 });
    assert.equal(seenSignals.length, 6);
    for (const entry of seenSignals) {
      assert.equal(entry.hasSignal, true, `Missing timeout signal on ${entry.url}`);
    }

    const hungPort = createHttpConsolePort({
      baseUrl: "http://127.0.0.1:43110",
      defaultTimeoutMs: 40,
      fetchImpl: async (url, init) => {
        if (url.endsWith("/api/session")) {
          return new Response(JSON.stringify({ csrfToken: "tok" }), { status: 200 });
        }
        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(init.signal?.reason ?? new DOMException("Timed out", "TimeoutError")),
            { once: true },
          );
        });
      },
    });
    await assert.rejects(
      () => hungPort.cancelRun({ repository: "acme/demo-app", runId: 1 }),
      (err: unknown) =>
        err instanceof DiagnosticError &&
        err.code === "UPSTREAM_FAILED" &&
        err.message.includes("/api/hil/cancel-run") &&
        err.message.includes("40ms") &&
        /already have taken effect/i.test(err.hint ?? ""),
    );

    const bodyTimeoutPort = createHttpConsolePort({
      baseUrl: "http://127.0.0.1:43110",
      defaultTimeoutMs: 40,
      fetchImpl: async (url) => {
        if (url.endsWith("/api/session")) {
          return new Response(JSON.stringify({ csrfToken: "tok" }), { status: 200 });
        }
        return {
          ok: true,
          status: 200,
          json: async () => {
            throw new DOMException("Body read timed out", "TimeoutError");
          },
          text: async () => "",
        } as unknown as Response;
      },
    });
    await assert.rejects(
      () =>
        bodyTimeoutPort.dispatchWorkflow({
          repository: "acme/demo-app",
          workflow: "ci.yml",
          ref: "main",
          inputs: {},
        }),
      (err: unknown) =>
        err instanceof DiagnosticError &&
        err.code === "UPSTREAM_FAILED" &&
        err.message.includes("/api/hil/dispatch") &&
        err.message.includes("40ms") &&
        !err.message.includes("does not parse as JSON") &&
        /already have taken effect/i.test(err.hint ?? ""),
    );

    const malformedConsolePort = createHttpConsolePort({
      baseUrl: "http://127.0.0.1:43110",
      fetchImpl: async () => new Response('{"csrfToken":"secret-csrf-xyz"', { status: 200 }),
    });
    await assert.rejects(
      () => malformedConsolePort.cancelRun({ repository: "acme/demo-app", runId: 1 }),
      (err: unknown) =>
        err instanceof DiagnosticError &&
        err.code === "UPSTREAM_FAILED" &&
        err.message.includes("does not parse as JSON") &&
        !err.message.includes("secret-csrf-xyz"),
    );
  });
});

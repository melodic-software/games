import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  createGhRunner,
  DiagnosticError,
  readPrStatus,
  readRunJobs,
} from "@melodic-software/github-cli";

import { DEFAULT_WAIT_SECONDS, type GitHubWaitInput, waitForGitHub } from "./core.ts";
import { createFakeWaitPort, TEST_REPOSITORY, TEST_RUN_ID } from "./test-support/wait-port.ts";

const RUN: GitHubWaitInput = { repository: TEST_REPOSITORY, kind: "run", id: TEST_RUN_ID };
const PULL_REQUEST: GitHubWaitInput = { repository: TEST_REPOSITORY, kind: "pr", id: 19 };
const COMMENT = "com.github.pull_request.comment.created.v1";

describe("waitForGitHub", () => {
  it("returns a completed run with its jobs, reading the run only once", async () => {
    const { port, calls } = createFakeWaitPort({ runStatus: "completed" });
    const waited = await waitForGitHub(RUN, port);
    assert.equal(waited.timedOut, false);
    assert.equal(waited.observedBy, "first-read");
    assert.equal(waited.timeoutSeconds, DEFAULT_WAIT_SECONDS);
    assert.ok(waited.elapsedMs >= 0);
    assert.ok(waited.status !== undefined && "jobs" in waited.status);
    assert.equal(waited.status.jobs[0]?.name, "agent");
    assert.deepEqual(calls, ["watchRun:4001", "runJobs:4001"]);
  });

  it("ends a wait without timeoutSeconds before Google Antigravity stops the call at 180 seconds", async () => {
    const waited = await waitForGitHub(RUN, createFakeWaitPort().port);
    assert.ok(waited.timeoutSeconds < 180, `default wait is ${waited.timeoutSeconds}s`);
    assert.equal(waited.timedOut, true);
  });

  it("returns the last run state without reading jobs when the wait times out", async () => {
    const { port, calls } = createFakeWaitPort();
    const waited = await waitForGitHub(RUN, port);
    assert.ok(waited.status !== undefined && "status" in waited.status);
    assert.equal(waited.status.status, "in_progress");
    assert.deepEqual(calls, ["watchRun:4001"]);
  });

  it("keeps a finished wait when the follow-up read fails", async () => {
    const { port } = createFakeWaitPort({ runStatus: "completed" });
    const waited = await waitForGitHub(RUN, {
      ...port,
      async readRunJobs() {
        throw new DiagnosticError("UPSTREAM_FAILED", "HTTP 502");
      },
    });
    assert.equal(waited.timedOut, false);
    assert.equal(waited.statusError, "HTTP 502");
    assert.ok(waited.status !== undefined && "conclusion" in waited.status);
    assert.equal(waited.status.conclusion, "success");
  });

  it("waits until a pull request is settled and reports why", async () => {
    const { port, calls } = createFakeWaitPort();
    const waited = await waitForGitHub(PULL_REQUEST, port);
    assert.equal(waited.outcome, "merged");
    assert.equal(waited.status && "state" in waited.status && waited.status.state, "MERGED");
    assert.deepEqual(calls, ["watchPr:19"]);
  });

  it("returns a pull request that is already merged without listening for an event", async () => {
    const { port, calls } = createFakeWaitPort();
    const waited = await waitForGitHub(
      { ...PULL_REQUEST, events: [COMMENT] },
      {
        ...port,
        async readPrStatus(request) {
          return { ...(await port.readPrStatus(request)), state: "MERGED" };
        },
      },
    );
    assert.equal(waited.timedOut, false);
    assert.equal(waited.observedBy, "first-read");
    assert.deepEqual(calls, ["prStatus:19"]);
  });

  it("returns at the first of the named events, and leaves the status out on request", async () => {
    const { port, calls } = createFakeWaitPort();
    const waited = await waitForGitHub(
      { ...PULL_REQUEST, events: [COMMENT], timeoutSeconds: 45, fetchStatusAfter: false },
      port,
    );
    assert.equal(waited.observedBy, "live-event");
    assert.equal(waited.timeoutSeconds, 45);
    assert.equal(waited.status, undefined);
    assert.deepEqual(calls, [
      "prStatus:19",
      `awaitEvent:https://github.com/acme/demo-app/pull/19:${COMMENT}`,
    ]);
  });

  for (const [name, input, runStatus] of [
    ["the first pull request read", { ...PULL_REQUEST, events: [COMMENT] }, "in_progress"],
    ["the follow-up read of a run", RUN, "completed"],
  ] as const) {
    it(`stops when the caller cancels during ${name}`, async () => {
      const controller = new AbortController();
      const runner = createGhRunner({
        exec: {
          async execFile(_file, _args, options) {
            controller.abort();
            return {
              stdout: "",
              stderr: "",
              exitCode: 1,
              aborted: options?.signal?.aborted ?? false,
            };
          },
        },
      });
      const { port } = createFakeWaitPort({ runStatus });
      await assert.rejects(
        () =>
          waitForGitHub(
            { ...input, signal: controller.signal },
            {
              ...port,
              readPrStatus: (request) => readPrStatus(runner, request),
              readRunJobs: (request) => readRunJobs(runner, request),
            },
          ),
        (error: unknown) => error instanceof DiagnosticError && error.code === "ABORTED",
      );
    });
  }

  for (const [name, input] of [
    ["a repository without an owner", { ...RUN, repository: "demo-app" }],
    ["a repository that leaves its path", { ...RUN, repository: "acme/../demo-app" }],
    ["an ID of zero", { ...RUN, id: 0 }],
    ["a wait of zero seconds", { ...RUN, timeoutSeconds: 0 }],
    ["a wait beyond an hour", { ...RUN, timeoutSeconds: 3_601 }],
    ["an event name with a space", { ...PULL_REQUEST, events: ["a b"] }],
    ["events for a run", { ...RUN, events: [COMMENT] }],
  ] as const) {
    it(`refuses ${name} before any read`, async () => {
      const { port, calls } = createFakeWaitPort();
      await assert.rejects(
        () => waitForGitHub(input, port),
        (error: unknown) => error instanceof DiagnosticError && error.code === "USAGE",
      );
      assert.deepEqual(calls, []);
    });
  }
});

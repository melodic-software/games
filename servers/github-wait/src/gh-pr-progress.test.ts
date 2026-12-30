import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DiagnosticError, type ExecPort } from "@melodic-software/github-cli";

import { createGitHubWaitPort } from "./gh-change-waiter.ts";

type ExecResult = Awaited<ReturnType<ExecPort["execFile"]>>;

const HEARD: ExecResult = {
  stdout: '{"type":"com.github.pull_request.check_suite.status.changed.v1"}\n',
  stderr: "",
  exitCode: 0,
};
const LISTEN_REFUSED: ExecResult = { stdout: "", stderr: "HTTP 403", exitCode: 1 };

function graphql(body: unknown, headers: readonly string[] = []): ExecResult {
  const isRefused = typeof body === "object" && body !== null && "errors" in body;
  return {
    stdout: `${["HTTP/2.0 200 OK", ...headers].join("\r\n")}\r\n\r\n${JSON.stringify(body)}`,
    stderr: isRefused ? "gh: refused" : "",
    exitCode: isRefused ? 1 : 0,
  };
}

function check(name: string, conclusion: string | null, more: object = {}) {
  return {
    name,
    conclusion,
    databaseId: 1,
    detailsUrl: `https://ci.example/${name}`,
    isRequired: true,
    checkSuite: {
      status: conclusion === null ? "IN_PROGRESS" : "COMPLETED",
      workflowRun: { workflow: { name: "CI" } },
    },
    ...more,
  };
}

function pr(more: object = {}, checks: readonly object[] = [], nextPage?: string): ExecResult {
  const contexts = {
    pageInfo: { hasNextPage: nextPage !== undefined, endCursor: nextPage ?? null },
    nodes: checks,
  };
  const pullRequest = {
    title: "Demo",
    state: "OPEN",
    isDraft: false,
    url: "https://github.com/acme/demo-app/pull/42",
    mergeStateStatus: "BLOCKED",
    isInMergeQueue: false,
    autoMergeRequest: null,
    reviewDecision: null,
    reviewThreads: { nodes: [] },
    timelineItems: { nodes: [] },
    commits: {
      nodes: [
        { commit: { committedDate: "2026-01-01T09:00:00Z", statusCheckRollup: { contexts } } },
      ],
    },
    ...more,
  };
  return graphql({ data: { repository: { pullRequest } } });
}

const PR_URL = "https://github.com/acme/demo-app/pull/42";
const WATCHED = [
  "com.github.pull_request.check_suite.status.changed.v1",
  "com.github.pull_request.head.changed.v1",
  "com.github.pull_request.merge_conflict.v1",
  "com.github.pull_request.review.submitted.v1",
  "com.github.pull_request.state.changed.v1",
];

const subscriptionList = (stdout: string, exitCode = 0): ExecResult => ({
  stdout,
  stderr: "",
  exitCode,
});

function ordersOf<Item>(items: readonly Item[]): Item[][] {
  return items.length === 0
    ? [[]]
    : items.flatMap((first, at) =>
        ordersOf(items.toSpliced(at, 1)).map((rest) => [first, ...rest]),
      );
}

function harness(
  reads: readonly ExecResult[],
  listens: readonly ExecResult[] = [],
  readMs = 0,
  subscriptions = subscriptionList("[]"),
) {
  const deleted: (string | undefined)[] = [];
  const releases: { timeoutMs: number; signal?: AbortSignal | undefined }[] = [];
  const queries: string[][] = [];
  const readTimeouts: number[] = [];
  const listened: string[][] = [];
  const sleeps: number[] = [];
  const [nextReads, nextListens] = [[...reads], [...listens]];
  let nowMs = 0;
  const port = createGitHubWaitPort({
    exec: {
      async execFile(_cmd, args, { timeoutMs, signal }) {
        if (args[1] === "subscription") {
          releases.push({ timeoutMs, signal });
          if (args[2] === "delete") {
            deleted.push(args[3]);
          }
          return subscriptions;
        }
        const isListen = args[0] === "event";
        if (!isListen) {
          readTimeouts.push(timeoutMs);
          nowMs += readMs;
        }
        (isListen ? listened : queries).push([...args]);
        const next = (isListen ? nextListens : nextReads).shift();
        assert.ok(next, `unexpected call: ${args.slice(0, 2).join(" ")}`);
        return next;
      },
    },
    clock: {
      now: () => nowMs,
      async sleep(ms) {
        sleeps.push(ms);
        nowMs += ms;
      },
    },
  });
  return {
    deleted,
    releases,
    queries,
    readTimeouts,
    listened,
    sleeps,
    wait: (timeoutSeconds = 600, signal?: AbortSignal) =>
      port.watchPr({ repository: "acme/demo-app", prNumber: 42, timeoutSeconds, signal }),
  };
}

describe("waiting for a pull request", () => {
  it("keeps waiting through changes until the pull request is merged", async () => {
    const h = harness(
      [
        pr({ autoMergeRequest: {} }, [check("test", null)]),
        pr({ isInMergeQueue: true }, [check("test", "SUCCESS")]),
        pr({ state: "MERGED" }),
      ],
      [HEARD, HEARD],
    );
    const waited = await h.wait();
    assert.equal(waited.outcome, "merged");
    assert.equal(waited.observedBy, "live-event");
    assert.equal(h.queries.length, 3);
    assert.deepEqual(h.sleeps, []);
  });

  const listed = subscriptionList(
    JSON.stringify([
      { id: "sub_ours", resourceUrl: PR_URL, eventTypes: WATCHED },
      { id: "sub_other_events", resourceUrl: PR_URL, eventTypes: WATCHED.slice(1) },
      { id: "sub_other_pr", resourceUrl: `${PR_URL}0`, eventTypes: WATCHED },
    ]),
  );

  for (const [state, reading, expected] of [
    ["merged", pr({ state: "MERGED" }), ["sub_ours"]],
    ["closed", pr({ state: "CLOSED" }), ["sub_ours"]],
    ["still open", pr({ mergeStateStatus: "DIRTY" }), []],
  ] as const) {
    it(`deletes ${expected.length} subscriptions when the pull request is ${state}`, async () => {
      const h = harness([reading], [], 0, listed);
      await h.wait();
      assert.deepEqual(h.deleted, expected);
    });
  }

  it("limits the cleanup to seconds and lets the caller cancel it", async () => {
    const h = harness([pr({ state: "MERGED" })], [], 0, listed);
    const { signal } = new AbortController();
    await h.wait(600, signal);
    assert.deepEqual(h.releases, [
      { timeoutMs: 5000, signal },
      { timeoutMs: 5000, signal },
    ]);
  });

  for (const [problem, answer] of [
    ["refused", subscriptionList("", 1)],
    ["unreadable", subscriptionList("{")],
  ] as const) {
    it(`reports the merge when the subscription list is ${problem}`, async () => {
      const h = harness([pr({ state: "MERGED" })], [], 0, answer);
      assert.equal((await h.wait()).outcome, "merged");
      assert.deepEqual(h.deleted, []);
    });
  }

  const removed = { nodes: [{ createdAt: "2026-01-01T11:00:00Z", reason: "failed_checks" }] };
  const settled: readonly [string, string, ExecResult][] = [
    ["closed", "closed", pr({ state: "CLOSED" })],
    ["in conflict", "merge-conflict", pr({ mergeStateStatus: "DIRTY", autoMergeRequest: {} })],
    [
      "failing a required check",
      "checks-failed",
      pr({ autoMergeRequest: {} }, [check("test", "FAILURE"), check("lint", null)]),
    ],
    ["out of the merge queue", "left-merge-queue", pr({ timelineItems: removed })],
    [
      "short of a review",
      "needs-review",
      pr({ autoMergeRequest: {}, reviewDecision: "REVIEW_REQUIRED" }, [check("test", "SUCCESS")]),
    ],
    [
      "holding an unresolved thread",
      "needs-review",
      pr({ reviewThreads: { nodes: [{ isResolved: false }] } }),
    ],
    [
      "failing an optional check that nobody waits for",
      "checks-failed",
      pr({ mergeStateStatus: "UNSTABLE" }, [
        check("lint", "FAILURE", { isRequired: false }),
        check("test", "SUCCESS"),
      ]),
    ],
    [
      "ready to merge",
      "checks-passed",
      pr({ mergeStateStatus: "CLEAN" }, [check("test", "SUCCESS")]),
    ],
  ];
  for (const [state, outcome, read] of settled) {
    it(`returns at once when the pull request is ${state}`, async () => {
      assert.equal((await harness([read]).wait()).outcome, outcome);
    });
  }

  const run = (databaseId: number, conclusion: string) => check("test", conclusion, { databaseId });
  const status = (hour: number, state: string) => ({
    context: "deploy",
    state,
    createdAt: `2026-01-01T0${hour}:00:00Z`,
    targetUrl: "https://ci.example/deploy",
    isRequired: true,
  });
  for (const [kind, older, newest] of [
    ["check run", [run(1, "FAILURE"), run(2, "CANCELLED")], run(3, "SUCCESS")],
    ["check run", [run(1, "SUCCESS"), run(2, "SUCCESS")], run(3, "FAILURE")],
    ["commit status", [status(1, "FAILURE"), status(2, "ERROR")], status(3, "SUCCESS")],
    ["commit status", [status(1, "SUCCESS"), status(2, "PENDING")], status(3, "FAILURE")],
  ] as const) {
    const result = "conclusion" in newest ? newest.conclusion : newest.state;
    it(`judges only the newest ${kind}, here ${result}, in whatever order they are listed`, async () => {
      for (const listed of ordersOf([...older, newest])) {
        const h = harness([pr({ mergeStateStatus: "CLEAN" }, listed)]);
        const outcome = result === "SUCCESS" ? "checks-passed" : "checks-failed";
        assert.equal((await h.wait()).outcome, outcome, JSON.stringify(listed));
      }
    });
  }

  it("names a failed commit status with its own link", async () => {
    const h = harness([pr({}, [status(1, "FAILURE")])]);
    assert.deepEqual((await h.wait()).pullRequest?.failedChecks, [
      { name: "deploy", url: "https://ci.example/deploy", isRequired: true },
    ]);
  });

  it("ignores a removal from the merge queue that is older than the last commit", async () => {
    const timelineItems = {
      nodes: [{ createdAt: "2026-01-01T08:00:00Z", reason: "failed_checks" }],
    };
    const waited = await harness([pr({ timelineItems, mergeStateStatus: "CLEAN" })]).wait();
    assert.equal(waited.outcome, "checks-passed");
    assert.equal(waited.pullRequest?.queueRemovalReason, undefined);
  });

  it("settles a pull request without any check, and says that it is a draft", async () => {
    const commit = { committedDate: "2026-01-01T09:00:00Z", statusCheckRollup: null };
    const commits = { nodes: [{ commit }] };
    const h = harness([pr({ commits, isDraft: true, mergeStateStatus: "DRAFT" })]);
    const waited = await h.wait();
    assert.equal(waited.outcome, "checks-passed");
    assert.equal(waited.pullRequest?.isDraft, true);
  });

  const optional = check("lint", "FAILURE", { isRequired: false });
  it("waits for the automatic merge when only an optional check failed", async () => {
    const h = harness([pr({ autoMergeRequest: {} }, [optional]), pr({ state: "MERGED" })], [HEARD]);
    assert.equal((await h.wait()).outcome, "merged");
  });

  it("uses an answer that also says that the limit is used up now", async () => {
    const merged = pr({ state: "MERGED" });
    const headers = "HTTP/2.0 200 OK\r\nX-Ratelimit-Remaining: 0\r\nX-Ratelimit-Reset: 300";
    const last = { ...merged, stdout: merged.stdout.replace("HTTP/2.0 200 OK", headers) };
    const h = harness([last]);
    assert.equal((await h.wait()).outcome, "merged");
    assert.deepEqual(h.sleeps, []);
  });

  it("reads every page of checks", async () => {
    const h = harness([
      pr({}, [check("test", "SUCCESS")], "page-2"),
      pr({}, [check("lint", "FAILURE")]),
    ]);
    assert.deepEqual((await h.wait()).pullRequest?.failedChecks, [
      { name: "lint", url: "https://ci.example/lint", isRequired: true },
    ]);
    assert.ok(h.queries[1]?.includes("after=page-2"));
  });

  it("shares the remaining time between the pages of one read", async () => {
    const h = harness([pr({}, [], "page-2"), pr({ state: "MERGED" })], [], 25_000);
    await h.wait(40);
    assert.deepEqual(h.readTimeouts, [30_000, 15_000]);
  });

  it("keeps waiting between two jobs of a running workflow", async () => {
    const between = check("build", "SUCCESS", {
      checkSuite: { status: "IN_PROGRESS", workflowRun: { workflow: { name: "CI" } } },
    });
    const h = harness(
      [
        pr({ mergeStateStatus: "CLEAN" }, [between]),
        pr({ mergeStateStatus: "CLEAN" }, [check("build", "SUCCESS")]),
      ],
      [HEARD],
    );
    assert.equal((await h.wait()).outcome, "checks-passed");
    assert.equal(h.listened.length, 1);
  });

  it("reads again soon while GitHub computes the merge state", async () => {
    const h = harness([pr({ mergeStateStatus: "UNKNOWN" }), pr({ mergeStateStatus: "CLEAN" })]);
    assert.equal((await h.wait()).outcome, "checks-passed");
    assert.deepEqual(h.sleeps, [30_000]);
  });

  it("waits for the merge when GitHub took the pull request out of the queue for it", async () => {
    const timelineItems = { nodes: [{ createdAt: "2026-01-01T11:00:00Z", reason: "merged" }] };
    const h = harness([
      pr({ timelineItems, mergeStateStatus: "CLEAN" }),
      pr({ timelineItems, state: "MERGED" }),
    ]);
    assert.equal((await h.wait()).outcome, "merged");
    assert.deepEqual(h.sleeps, [30_000]);
  });

  it("listens in the merge queue, where GitHub computes no merge state", async () => {
    const queued = pr({ mergeStateStatus: "UNKNOWN", isInMergeQueue: true });
    const h = harness([queued, pr({ state: "MERGED" })], [HEARD]);
    assert.equal((await h.wait()).outcome, "merged");
    assert.deepEqual(h.sleeps, []);
  });

  it("pauses until the reset time when the limit is used up", async () => {
    const limited = graphql({ errors: [{ type: "RATE_LIMITED" }] }, [
      "X-Ratelimit-Remaining: 0",
      "X-Ratelimit-Reset: 300",
    ]);
    const h = harness([limited, pr({ state: "MERGED" })]);
    assert.equal((await h.wait()).outcome, "merged");
    assert.deepEqual(h.sleeps, [300_000]);
  });

  it("checks at the interval once the listener is refused", async () => {
    const running = pr({}, [check("test", null)]);
    const h = harness([running, running, pr({ state: "MERGED" })], [LISTEN_REFUSED]);
    const waited = await h.wait();
    assert.equal(waited.fallbackReason, "HTTP 403");
    assert.equal(h.listened.length, 1);
    assert.deepEqual(h.sleeps, [30_000, 30_000]);
  });

  it("returns the last state at the timeout", async () => {
    const running = pr({}, [check("test", null)]);
    const waited = await harness([running, running, running], [LISTEN_REFUSED]).wait(40);
    assert.equal(waited.timedOut, true);
    assert.equal(waited.outcome, undefined);
    assert.equal(waited.pullRequest?.pendingChecks, 1);
  });

  it("does not retry a missing pull request", async () => {
    const missing = graphql({
      data: { repository: { pullRequest: null } },
      errors: [{ type: "NOT_FOUND" }],
    });
    await assert.rejects(
      () => harness([missing]).wait(),
      (error) => error instanceof DiagnosticError && error.code === "UPSTREAM_FAILED",
    );
  });
});

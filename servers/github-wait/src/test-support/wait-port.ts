import type { GitHubWaitPort } from "../wait-types.ts";

export const TEST_REPOSITORY = "acme/demo-app";
export const TEST_RUN_ID = 4001;

export function createFakeWaitPort(state: { readonly runStatus?: string } = {}): {
  readonly port: GitHubWaitPort;
  readonly calls: string[];
} {
  const { runStatus = "in_progress" } = state;
  const calls: string[] = [];
  const pullRequest = {
    title: "Demo PR",
    state: "OPEN",
    isDraft: false,
    mergeStateStatus: "CLEAN",
  };
  const port: GitHubWaitPort = {
    async readPrStatus({ repository, prNumber }) {
      calls.push(`prStatus:${prNumber}`);
      return {
        ...pullRequest,
        number: prNumber,
        url: `https://github.com/${repository}/pull/${prNumber}`,
      };
    },
    async readRunJobs({ runId }) {
      calls.push(`runJobs:${runId}`);
      return [{ name: "agent", status: "completed", conclusion: "success" }];
    },
    async awaitEvent({ resourceUrl, events }) {
      calls.push(`awaitEvent:${resourceUrl}:${events.join(",")}`);
      return { timedOut: false, event: { type: "com.github.pull_request.comment.created.v1" } };
    },
    async watchPr({ repository, prNumber }) {
      calls.push(`watchPr:${prNumber}`);
      return {
        timedOut: false,
        event: null,
        observedBy: "live-event",
        outcome: "merged",
        pullRequest: {
          ...pullRequest,
          number: prNumber,
          state: "MERGED",
          url: `https://github.com/${repository}/pull/${prNumber}`,
          isInMergeQueue: false,
          hasAutoMerge: false,
          failedChecks: [],
          pendingChecks: 0,
          hasRunningWorkflow: false,
          needsReview: false,
        },
      };
    },
    async watchRun({ repository, runId }) {
      calls.push(`watchRun:${runId}`);
      const completed = runStatus === "completed";
      return {
        timedOut: !completed,
        event: null,
        ...(completed ? { observedBy: "first-read" as const } : {}),
        run: {
          id: runId,
          name: "Ad-hoc Agent",
          status: runStatus,
          conclusion: completed ? "success" : null,
          htmlUrl: `https://github.com/${repository}/actions/runs/${runId}`,
        },
      };
    },
  };
  return { port, calls };
}

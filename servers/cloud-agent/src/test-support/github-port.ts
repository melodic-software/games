import type { GitHubPort, RateLimits } from "../port-types.ts";
import { TEST_RUN_ID } from "./config.ts";

type RepositoryMetadata = Awaited<ReturnType<GitHubPort["getRepositoryMetadata"]>>;

const API_RESET = "2030-01-01T00:00:00.000Z";
export const TEST_RATE_LIMITS: RateLimits = {
  rest: { remaining: 4_900, resetsAt: API_RESET },
  graphql: { remaining: 4_800, resetsAt: API_RESET },
};

export function createFakeGitHub(
  state: {
    readonly runStatus?: string;
    readonly metadata?: Readonly<Record<string, RepositoryMetadata>>;
    readonly workflowRunId?: number | undefined;
    readonly remainingApiCalls?: number;
    readonly activeRuns?: number | undefined;
  } = {},
): { readonly port: GitHubPort; readonly calls: string[] } {
  const { runStatus, metadata, workflowRunId, remainingApiCalls, activeRuns } = {
    runStatus: "in_progress",
    metadata: {} as Readonly<Record<string, RepositoryMetadata>>,
    workflowRunId: TEST_RUN_ID,
    remainingApiCalls: 5_000,
    activeRuns: 0,
    ...state,
  };
  const calls: string[] = [];
  const port: GitHubPort = {
    async getRepositoryMetadata(req) {
      calls.push(`gh.repoMeta:${req.repository}`);
      return metadata[req.repository] ?? { id: 1001, visibility: "private", isPrivate: true };
    },
    async getApiBudget() {
      calls.push("gh.apiBudget");
      return { remaining: remainingApiCalls, resetsAt: API_RESET };
    },
    async getRateLimits() {
      return TEST_RATE_LIMITS;
    },
    async listRecentRuns(req) {
      calls.push(`gh.recentRuns:${req.workflow}`);
      return activeRuns === undefined
        ? undefined
        : Array.from({ length: activeRuns }, (_, index) => ({ id: index, status: "queued" }));
    },
    async listOpenPullRequests(req) {
      calls.push(`gh.openPullRequests:${req.repository}`);
      return { total: 0, pullRequests: [], graphqlPoints: 1 };
    },
    async dispatchWorkflow(req) {
      calls.push(
        `gh.dispatch:${req.repository}:${req.workflow}@${req.ref}:${JSON.stringify(req.inputs)}`,
      );
      return { workflowRunId, via: "github" };
    },
    async createIssue(req) {
      calls.push(`gh.createIssue:${req.repository}:${req.title}`);
      return { number: 77, url: `https://github.com/${req.repository}/issues/77` };
    },
    async linkSubIssue(req) {
      calls.push(`gh.linkSubIssue:${req.parentIssueNumber}->${req.childIssueNumber}`);
    },
    async addIssueLabels(req) {
      calls.push(`gh.addLabels:${req.issueNumber}:${req.labels.join(",")}`);
    },
    async getIssueStatus(req) {
      calls.push(`gh.issueStatus:${req.issueNumber}`);
      return {
        number: req.issueNumber,
        title: "Delegated task",
        state: "OPEN",
        url: `https://github.com/${req.repository}/issues/${req.issueNumber}`,
        labels: ["agent"],
        labelsTruncated: false,
        subIssues: [],
        subIssuesTruncated: false,
      };
    },
    async getRunStatus(req) {
      calls.push(`gh.runStatus:${req.runId}`);
      return {
        id: req.runId,
        name: "Ad-hoc Agent",
        status: runStatus,
        conclusion: runStatus === "completed" ? "success" : null,
        htmlUrl: `https://github.com/${req.repository}/actions/runs/${req.runId}`,
        jobs: [],
      };
    },
    async getPrStatus(req) {
      calls.push(`gh.prStatus:${req.prNumber}`);
      return {
        number: req.prNumber,
        title: "Demo PR",
        state: "OPEN",
        isDraft: false,
        mergeStateStatus: "CLEAN",
        url: `https://github.com/${req.repository}/pull/${req.prNumber}`,
      };
    },
    async cancelRun(req) {
      calls.push(`gh.cancel:${req.runId}`);
    },
    async deleteRun(req) {
      calls.push(`gh.delete:${req.runId}`);
    },
  };
  return { port, calls };
}

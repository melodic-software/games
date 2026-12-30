import type { PrStatusSummary, ResourceKind, RunStatusSummary } from "@melodic-software/github-cli";

export type CloudAgentTransport = "console" | "github" | "gh-fallback";

export type FetchPort = (url: string, init?: RequestInit) => Promise<Response>;

interface DispatchWorkflowRequest {
  readonly repository: string;
  readonly workflow: string;
  readonly ref: string;
  readonly inputs: Readonly<Record<string, string>>;
}

export interface DispatchWorkflowResult {
  readonly workflowRunId?: number | undefined;
  readonly runUrl?: string | undefined;
  readonly htmlUrl?: string | undefined;
  readonly via: "github" | "console";
  readonly transport?: CloudAgentTransport | undefined;
  readonly fallbackReason?: string | undefined;
}

interface CreateIssueRequest {
  readonly repository: string;
  readonly title: string;
  readonly body: string;
  readonly labels: readonly string[];
}

export interface CreatedIssue {
  readonly number: number;
  readonly url: string;
}

export interface IssueStatusSummary {
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly url: string;
  readonly labels: readonly string[];
  readonly labelsTruncated: boolean;
  readonly subIssues: readonly {
    readonly number: number;
    readonly title: string;
    readonly state: string;
  }[];
  readonly subIssuesTruncated: boolean;
}

export interface ListedRun {
  readonly id: number | undefined;
  readonly status: string;
  readonly title?: string | undefined;
}

export interface ArtifactSummary {
  readonly kind: ResourceKind;
  readonly id: string;
  readonly name: string;
  readonly type?: string | undefined;
  readonly sizeInBytes?: number | undefined;
  readonly updatedAt?: string | undefined;
}

interface RepositoryMetadata {
  readonly id: number;
  readonly visibility: string;
  readonly isPrivate: boolean;
}

export interface ApiBudget {
  readonly remaining: number;
  readonly resetsAt: string;
}

export interface GitHubPort {
  getRepositoryMetadata(request: { readonly repository: string }): Promise<RepositoryMetadata>;
  getApiBudget(): Promise<ApiBudget>;
  /** Resolves to undefined when the repository has no such workflow. */
  listRecentRuns(request: {
    readonly repository: string;
    readonly workflow: string;
  }): Promise<readonly ListedRun[] | undefined>;
  dispatchWorkflow(request: DispatchWorkflowRequest): Promise<DispatchWorkflowResult>;
  createIssue(request: CreateIssueRequest): Promise<CreatedIssue>;
  linkSubIssue(request: {
    readonly repository: string;
    readonly parentIssueNumber: number;
    readonly childIssueNumber: number;
  }): Promise<void>;
  addIssueLabels(request: {
    readonly repository: string;
    readonly issueNumber: number;
    readonly labels: readonly string[];
  }): Promise<void>;
  getIssueStatus(request: {
    readonly repository: string;
    readonly issueNumber: number;
  }): Promise<IssueStatusSummary>;
  getRunStatus(request: {
    readonly repository: string;
    readonly runId: number;
  }): Promise<RunStatusSummary>;
  getPrStatus(request: {
    readonly repository: string;
    readonly prNumber: number;
  }): Promise<PrStatusSummary>;
  listIssueArtifacts(request: {
    readonly repository: string;
    readonly issueNumber: number;
  }): Promise<readonly ArtifactSummary[]>;
  viewIssueArtifact(request: {
    readonly repository: string;
    readonly issueNumber: number;
    readonly artifactNumber: number;
  }): Promise<string>;
  listPrArtifacts(request: {
    readonly repository: string;
    readonly prNumber: number;
  }): Promise<readonly ArtifactSummary[]>;
  viewPrArtifact(request: {
    readonly repository: string;
    readonly prNumber: number;
    readonly artifactNumber: number;
  }): Promise<string>;
  listRunArtifacts(request: {
    readonly repository: string;
    readonly runId: number;
  }): Promise<readonly ArtifactSummary[]>;
  fetchRunArtifactText?(request: {
    readonly repository: string;
    readonly runId: number;
    readonly artifactId: number;
    readonly entry?: string | undefined;
  }): Promise<string>;
  cancelRun(request: { readonly repository: string; readonly runId: number }): Promise<void>;
  deleteRun(request: { readonly repository: string; readonly runId: number }): Promise<void>;
}

export interface ConsolePort {
  dispatchWorkflow(request: DispatchWorkflowRequest): Promise<DispatchWorkflowResult>;
  cancelRun(request: { readonly repository: string; readonly runId: number }): Promise<void>;
  deleteRun(request: { readonly repository: string; readonly runId: number }): Promise<void>;
  listRunArtifacts(request: {
    readonly repository: string;
    readonly runId: number;
  }): Promise<readonly ArtifactSummary[]>;
  fetchRunArtifactText(request: {
    readonly repository: string;
    readonly runId: number;
    readonly artifactId: number;
    readonly entry?: string | undefined;
  }): Promise<string>;
}

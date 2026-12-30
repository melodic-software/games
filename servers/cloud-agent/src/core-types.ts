import type {
  ClockPort,
  ExecPort,
  PrStatusSummary,
  ResourceKind,
  RunStatusSummary,
} from "@melodic-software/github-cli";

import type { ResolvedCloudAgentConfig, WarningPort } from "./config.ts";
import type { BoundedRunKind } from "./dispatch-context.ts";
import type { CloudTargetDescription } from "./placement-gate.ts";
import type {
  ArtifactSummary,
  CloudAgentTransport,
  ConsolePort,
  CreatedIssue,
  DispatchWorkflowResult,
  FetchPort,
  GitHubPort,
  IssueStatusSummary,
} from "./port-types.ts";

export const DEFAULT_REF = "main";

export const DEFAULT_ARTIFACT_MAX_CHARS = 50_000;

export interface StartCloudRunInput {
  readonly repository: string;
  readonly task: string;
  readonly contextRepos?: readonly string[] | undefined;
  readonly runTests?: boolean | undefined;
}

export interface StartCloudRunResult {
  readonly repository: string;
  readonly runId?: number | undefined;
  readonly url?: string | undefined;
  readonly note?: string | undefined;
}

export interface DispatchCloudWorkflowInput {
  readonly repository: string;
  readonly workflow: string;
  readonly ref?: string | undefined;
  readonly inputs?: Readonly<Record<string, string>> | undefined;
  readonly contextRepos?: readonly string[] | undefined;
  readonly prefetchUrls?: readonly string[] | undefined;
}

export interface DelegateCloudIssueInput {
  readonly repository: string;
  readonly title: string;
  readonly body: string;
  readonly labels?: readonly string[] | undefined;
  readonly parentIssueNumber?: number | undefined;
  readonly triggerLabels?: readonly string[] | undefined;
  readonly workflow?: string | undefined;
  readonly ref?: string | undefined;
  readonly inputs?: Readonly<Record<string, string>> | undefined;
  readonly contextRepos?: readonly string[] | undefined;
  readonly prefetchUrls?: readonly string[] | undefined;
  readonly includeIssueNumberInput?: boolean | undefined;
  readonly issueNumberInputKey?: string | undefined;
}

export interface DelegateCloudIssueResult {
  readonly repository: string;
  readonly issue: CreatedIssue;
  readonly parentIssueNumber?: number | undefined;
  readonly linkedSubIssue: boolean;
  readonly triggerLabels: readonly string[];
  readonly dispatch?: DispatchWorkflowResult | undefined;
}

export interface GetCloudStatusInput {
  readonly repository: string;
  readonly kind: ResourceKind;
  readonly id: number;
}

export type CloudStatusResult =
  | { readonly repository: string; readonly kind: "issue"; readonly status: IssueStatusSummary }
  | { readonly repository: string; readonly kind: "pr"; readonly status: PrStatusSummary }
  | { readonly repository: string; readonly kind: "run"; readonly status: RunStatusSummary };

export interface ListCloudArtifactsInput {
  readonly repository: string;
  readonly kind: ResourceKind;
  readonly id: number;
}

export interface FetchCloudArtifactInput {
  readonly repository: string;
  readonly kind: ResourceKind;
  readonly id: number;
  readonly artifactId: number;
  readonly entry?: string | undefined;
  readonly maxChars?: number | undefined;
}

export interface FetchCloudArtifactResult {
  readonly repository: string;
  readonly kind: ResourceKind;
  readonly id: number;
  readonly artifactId: number;
  readonly content: string;
  readonly truncated: boolean;
  readonly totalChars: number;
  readonly totalBytes: number;
  readonly maxChars: number;
  readonly transport?: CloudAgentTransport | undefined;
  readonly fallbackReason?: string | undefined;
  readonly guidance?: string | undefined;
}

export interface CloudRunActionInput {
  readonly repository: string;
  readonly runId: number;
}

export interface CloudTargetsSummary {
  readonly source: ResolvedCloudAgentConfig["source"];
  readonly configPath?: string | undefined;
  readonly repositories: readonly string[];
  readonly allowedWorkflows: readonly string[];
  readonly consoleConfigured: boolean;
}

interface CancelCloudRunResult {
  readonly repository: string;
  readonly runId: number;
  readonly via: "console" | "github";
  readonly transport?: CloudAgentTransport | undefined;
  readonly fallbackReason?: string | undefined;
  readonly cancelled: true;
}

interface DeleteCloudRunResult {
  readonly repository: string;
  readonly runId: number;
  readonly via: "console" | "github";
  readonly transport?: CloudAgentTransport | undefined;
  readonly fallbackReason?: string | undefined;
  readonly deleted: true;
}

export interface CloudAgentService {
  listTargets(): CloudTargetsSummary;
  describeTarget(input: { readonly repository: string }): Promise<CloudTargetDescription>;
  startBoundedRun(kind: BoundedRunKind, input: StartCloudRunInput): Promise<StartCloudRunResult>;
  dispatchWorkflow(input: DispatchCloudWorkflowInput): Promise<DispatchWorkflowResult>;
  delegateIssue(input: DelegateCloudIssueInput): Promise<DelegateCloudIssueResult>;
  getStatus(input: GetCloudStatusInput): Promise<CloudStatusResult>;
  listArtifacts(input: ListCloudArtifactsInput): Promise<readonly ArtifactSummary[]>;
  fetchArtifact(input: FetchCloudArtifactInput): Promise<FetchCloudArtifactResult>;
  cancelRun(input: CloudRunActionInput): Promise<CancelCloudRunResult>;
  deleteRun(input: CloudRunActionInput): Promise<DeleteCloudRunResult>;
}

export interface CreateCloudAgentServiceOptions {
  readonly config: ResolvedCloudAgentConfig;
  readonly allowDispatch?: boolean | undefined;
  readonly allowDelete?: boolean | undefined;
  readonly github?: GitHubPort | undefined;
  readonly console?: ConsolePort | undefined;
  readonly exec?: ExecPort | undefined;
  readonly fetchImpl?: FetchPort | undefined;
  /** Receives the raw cause of a failed read, which the caller never sees. */
  readonly log?: WarningPort | undefined;
  readonly clock?: Pick<ClockPort, "now"> | undefined;
}

export type PrLifecycleState = "OPEN" | "CLOSED" | "MERGED";
export type PrMergeState =
  "CLEAN" | "DIRTY" | "BLOCKED" | "BEHIND" | "UNSTABLE" | "DRAFT" | "UNKNOWN" | "HAS_HOOKS";
export type PrReviewDecision = "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | "NONE";
export type PrCheckState = "passed" | "failed" | "pending";

export interface PrCheckItem {
  readonly name: string;
  readonly state: PrCheckState;
  readonly conclusion: string | null;
  readonly url: string;
  readonly isRequired: boolean;
}

export interface PrSnapshot {
  readonly number: number;
  readonly title: string;
  readonly state: PrLifecycleState;
  readonly isDraft: boolean;
  readonly headSha: string;
  readonly url: string;
  readonly mergeState: PrMergeState;
  readonly reviewDecision: PrReviewDecision;
  readonly unresolvedThreads: number;
  readonly isInMergeQueue: boolean;
  readonly hasAutoMerge: boolean;
  readonly checks: readonly PrCheckItem[];
}

export interface CheckRunSummary {
  readonly id: number;
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
  readonly annotationsCount: number;
}

export interface WorkflowJobRecord {
  readonly id: number;
  readonly name: string;
  readonly status: string;
  readonly conclusion: string | null;
}

export interface CapabilityAdvisory {
  readonly code: "preferred_unavailable";
  readonly preferred: string;
  readonly fallback: string;
  readonly reason: string;
  readonly tradeOff: string;
  readonly installHint: string;
}

export interface PrReadPort {
  readPrSnapshot(repo: string, prNumber: number, signal?: AbortSignal): Promise<PrSnapshot>;
  readPrHeadSha(repo: string, prNumber: number, signal?: AbortSignal): Promise<string>;
  listCheckRuns(
    repo: string,
    headSha: string,
    signal?: AbortSignal,
  ): Promise<readonly CheckRunSummary[]>;
  listCheckAnnotations(
    repo: string,
    checkRunId: number,
    signal?: AbortSignal,
  ): Promise<readonly unknown[]>;
  listRunJobs(
    repo: string,
    runId: number,
    signal?: AbortSignal,
  ): Promise<readonly WorkflowJobRecord[]>;
  findLatestFailedRunId(
    repo: string,
    prNumber: number,
    signal?: AbortSignal,
  ): Promise<number | undefined>;
}

export type EventStreamResult =
  | { readonly kind: "event"; readonly event: unknown }
  | { readonly kind: "timeout" }
  | {
      readonly kind: "unavailable";
      readonly detail: string;
      readonly fallback: boolean;
      readonly advisory?: CapabilityAdvisory | undefined;
    };

export interface EventStreamPort {
  listen(request: {
    readonly repository: string;
    readonly prNumber: number;
    readonly timeoutSeconds: number;
    readonly signal?: AbortSignal | undefined;
  }): Promise<EventStreamResult>;
}

export interface LogArchivePort {
  downloadRunLogsZip(
    repo: string,
    runId: number,
    maxArchiveBytes: number,
    signal?: AbortSignal,
  ): Promise<Uint8Array>;
}

export interface ProcessSpec {
  readonly command: string;
  readonly args: readonly string[];
  readonly timeoutMs?: number | undefined;
  readonly maxBytes?: number | undefined;
  readonly cwd?: string | undefined;
  readonly env?: Readonly<Record<string, string | undefined>> | undefined;
  readonly signal?: AbortSignal | undefined;
}

export interface ProcessOutcome {
  readonly exitCode: number | null;
  readonly stdout: string;
  readonly stdoutBytes: Uint8Array;
  readonly stderr: string;
  readonly timedOut: boolean;
  readonly aborted?: boolean | undefined;
  readonly missingBinary: boolean;
}

export interface ProcessRunnerPort {
  run(spec: ProcessSpec): Promise<ProcessOutcome>;
}

export interface MonitorClockPort {
  now(): number;
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

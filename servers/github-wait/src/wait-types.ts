import type {
  PreferredCapabilityAdvisory,
  PrStatusSummary,
  RunJobSummary,
  RunSummary,
} from "@melodic-software/github-cli";

interface FailedCheck {
  readonly name: string;
  readonly url: string;
  readonly isRequired: boolean;
}

/** Counts only the newest run of each check on the last commit. */
export interface PrProgress extends PrStatusSummary {
  readonly isInMergeQueue: boolean;
  readonly hasAutoMerge: boolean;
  readonly failedChecks: readonly FailedCheck[];
  readonly pendingChecks: number;
  readonly hasRunningWorkflow: boolean;
  /** A review is missing, asks for changes, or has an unresolved thread. */
  readonly needsReview: boolean;
  /** Set when the pull request left the merge queue after its last commit. */
  readonly queueRemovalReason?: string | undefined;
}

/** Why nothing more happens to a pull request until someone acts on it. */
export type PrOutcome =
  | "merged"
  | "closed"
  | "checks-failed"
  | "merge-conflict"
  | "left-merge-queue"
  | "needs-review"
  | "checks-passed";

interface EventWaitRequest {
  readonly resourceUrl: string;
  readonly events: readonly string[];
  readonly timeoutSeconds: number;
  readonly signal?: AbortSignal | undefined;
}

interface EventWaitResult {
  readonly timedOut: boolean;
  readonly event: unknown;
}

/** How a wait learned its answer: the state it first read, a live event, or a later check. */
export type WaitObservation = "first-read" | "live-event" | "status-check";

export interface RunWaitResult extends EventWaitResult {
  readonly observedBy?: WaitObservation | undefined;
  /** Why live events were not used for a run that could have had them. */
  readonly fallbackReason?: string | undefined;
  readonly fallbackAdvisory?: PreferredCapabilityAdvisory | undefined;
  /** The last state read, or undefined if no read succeeded. */
  readonly run?: RunSummary | undefined;
}

export interface PrWaitResult extends EventWaitResult {
  readonly observedBy?: WaitObservation | undefined;
  readonly fallbackReason?: string | undefined;
  readonly fallbackAdvisory?: PreferredCapabilityAdvisory | undefined;
  /** Absent when the wait timed out. */
  readonly outcome?: PrOutcome | undefined;
  /** The last state read, or undefined if no read succeeded. */
  readonly pullRequest?: PrProgress | undefined;
}

/** Reads and listens only. */
export interface GitHubWaitPort {
  awaitEvent(request: EventWaitRequest): Promise<EventWaitResult>;
  watchRun(request: {
    readonly repository: string;
    readonly runId: number;
    readonly timeoutSeconds: number;
    readonly signal?: AbortSignal | undefined;
  }): Promise<RunWaitResult>;
  watchPr(request: {
    readonly repository: string;
    readonly prNumber: number;
    readonly timeoutSeconds: number;
    readonly signal?: AbortSignal | undefined;
  }): Promise<PrWaitResult>;
  readRunJobs(request: {
    readonly repository: string;
    readonly runId: number;
    readonly signal?: AbortSignal | undefined;
  }): Promise<readonly RunJobSummary[]>;
  readPrStatus(request: {
    readonly repository: string;
    readonly prNumber: number;
    readonly signal?: AbortSignal | undefined;
  }): Promise<PrStatusSummary>;
}

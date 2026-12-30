import {
  assertPositiveInt,
  assertRepositoryName,
  buildGitHubResourceUrl,
  DiagnosticError,
  type PreferredCapabilityAdvisory,
  type PrStatusSummary,
  type ResourceKind,
  type RunStatusSummary,
  type RunSummary,
} from "@melodic-software/github-cli";

import { createGitHubWaitPort } from "./gh-change-waiter.ts";
import type { GitHubWaitPort, PrOutcome, PrProgress, WaitObservation } from "./wait-types.ts";

/** Issues are absent because no source reports their changes. */
export type WaitTargetKind = Exclude<ResourceKind, "issue">;

export const MIN_WAIT_SECONDS = 1;
export const MAX_WAIT_SECONDS = 3_600;
/** Google Antigravity stops every tool call after 180 seconds and has no setting for it. */
export const DEFAULT_WAIT_SECONDS = 150;

const FINISHED_PR_STATES: ReadonlySet<string> = new Set(["MERGED", "CLOSED"]);

export interface GitHubWaitInput {
  readonly repository: string;
  readonly kind: WaitTargetKind;
  readonly id: number;
  /** Ends a pull request wait at the first of these events instead of when it is settled. */
  readonly events?: readonly string[] | undefined;
  readonly timeoutSeconds?: number | undefined;
  readonly fetchStatusAfter?: boolean | undefined;
  readonly signal?: AbortSignal | undefined;
}

interface WaitAnswer {
  readonly timedOut: boolean;
  readonly event: unknown;
  readonly observedBy?: WaitObservation | undefined;
  readonly fallbackReason?: string | undefined;
  readonly fallbackAdvisory?: PreferredCapabilityAdvisory | undefined;
  readonly outcome?: PrOutcome | undefined;
  readonly status?: PrStatusSummary | PrProgress | RunStatusSummary | RunSummary | undefined;
  readonly statusError?: string | undefined;
}

export interface GitHubWaitResult extends WaitAnswer {
  readonly repository: string;
  readonly kind: WaitTargetKind;
  readonly id: number;
  readonly resourceUrl: string;
  readonly elapsedMs: number;
  readonly timeoutSeconds: number;
}

function assertEventNames(kind: WaitTargetKind, events: readonly string[]): readonly string[] {
  if (kind === "run" && events.length > 0) {
    throw new DiagnosticError(
      "USAGE",
      "Events end only a pull request wait; a run wait ends when the run completes.",
    );
  }
  for (const evt of events) {
    if (!/^[a-z0-9_.:-]+$/i.test(evt)) {
      throw new DiagnosticError("USAGE", `Invalid event name "${evt}".`);
    }
  }
  return events;
}

function resolveTimeoutSeconds(timeoutSeconds: number | undefined): number {
  const resolved = timeoutSeconds ?? DEFAULT_WAIT_SECONDS;
  if (!Number.isInteger(resolved) || resolved < MIN_WAIT_SECONDS || resolved > MAX_WAIT_SECONDS) {
    throw new DiagnosticError(
      "USAGE",
      `timeoutSeconds must be an integer between ${MIN_WAIT_SECONDS} and ${MAX_WAIT_SECONDS}.`,
    );
  }
  return resolved;
}

interface TargetWait {
  readonly github: GitHubWaitPort;
  readonly repository: string;
  readonly id: number;
  readonly timeoutSeconds: number;
  readonly fetchStatusAfter: boolean;
  readonly signal: AbortSignal | undefined;
}

async function readAfterWait<T>(
  read: () => Promise<T>,
): Promise<{ readonly value?: T; readonly statusError?: string }> {
  try {
    return { value: await read() };
  } catch (error) {
    if (error instanceof DiagnosticError && error.code === "ABORTED") {
      throw error;
    }
    return { statusError: error instanceof Error ? error.message : String(error) };
  }
}

async function awaitRunCompletion(request: TargetWait): Promise<WaitAnswer> {
  const { github, repository, id: runId, timeoutSeconds, signal } = request;
  const { run, ...waited } = await github.watchRun({ repository, runId, timeoutSeconds, signal });
  if (!request.fetchStatusAfter || run === undefined) {
    return waited;
  }
  if (waited.timedOut) {
    return { ...waited, status: run };
  }
  const { value: jobs, statusError } = await readAfterWait(() =>
    github.readRunJobs({ repository, runId, signal }),
  );
  return jobs === undefined
    ? { ...waited, status: run, statusError }
    : { ...waited, status: { ...run, jobs } };
}

async function awaitPullRequestSettled(request: TargetWait): Promise<WaitAnswer> {
  const { github, repository, id: prNumber, timeoutSeconds, signal } = request;
  const { pullRequest, ...waited } = await github.watchPr({
    repository,
    prNumber,
    timeoutSeconds,
    signal,
  });
  return request.fetchStatusAfter ? { ...waited, status: pullRequest } : waited;
}

async function awaitPullRequestEvent(
  request: TargetWait & { readonly resourceUrl: string; readonly events: readonly string[] },
): Promise<WaitAnswer> {
  const { github, repository, id: prNumber, resourceUrl, events, timeoutSeconds, signal } = request;
  const current = await github.readPrStatus({ repository, prNumber, signal });
  if (FINISHED_PR_STATES.has(current.state.toUpperCase())) {
    return { timedOut: false, event: null, observedBy: "first-read", status: current };
  }
  const waited = await github.awaitEvent({ resourceUrl, events, timeoutSeconds, signal });
  const observed: WaitAnswer = waited.timedOut ? waited : { ...waited, observedBy: "live-event" };
  if (!request.fetchStatusAfter) {
    return observed;
  }
  const { value: status, statusError } = await readAfterWait(() =>
    github.readPrStatus({ repository, prNumber, signal }),
  );
  return { ...observed, status, statusError };
}

function awaitTarget(
  request: TargetWait,
  target: {
    readonly kind: WaitTargetKind;
    readonly resourceUrl: string;
    readonly events: readonly string[];
  },
): Promise<WaitAnswer> {
  if (target.kind === "run") {
    return awaitRunCompletion(request);
  }
  return target.events.length === 0
    ? awaitPullRequestSettled(request)
    : awaitPullRequestEvent({ ...request, ...target });
}

export async function waitForGitHub(
  input: GitHubWaitInput,
  github: GitHubWaitPort = createGitHubWaitPort(),
): Promise<GitHubWaitResult> {
  const { kind } = input;
  const repository = assertRepositoryName(input.repository);
  const id = assertPositiveInt(input.id, `${kind} id`);
  const timeoutSeconds = resolveTimeoutSeconds(input.timeoutSeconds);
  const events = assertEventNames(kind, input.events ?? []);
  const resourceUrl = buildGitHubResourceUrl(repository, kind, id);
  const startedAt = Date.now();
  const request = {
    github,
    repository,
    id,
    timeoutSeconds,
    fetchStatusAfter: input.fetchStatusAfter ?? true,
    signal: input.signal,
  };
  const answer = await awaitTarget(request, { kind, resourceUrl, events });
  return {
    repository,
    kind,
    id,
    resourceUrl,
    elapsedMs: Math.max(0, Date.now() - startedAt),
    timeoutSeconds,
    ...answer,
  };
}

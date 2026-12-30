import { setTimeout as delay } from "node:timers/promises";

import {
  buildGitHubResourceUrl,
  type ClockPort,
  classifyEventListenFallback,
  createGhRunner,
  DiagnosticError,
  type ExecPort,
  formatGhFailure,
  type GhRunner,
  isRunCompleted,
  MS_PER_SECOND,
  type PreferredCapabilityAdvisory,
  parseExternalJson,
  type ReadRequest,
  type RunSummary,
  readPrStatus,
  readRunJobs,
  type UnavailableReading,
} from "@melodic-software/github-cli";

import { releaseSubscriptions } from "./gh-event-subscriptions.ts";
import { isStateDelayed, readPrProgress, settlePr } from "./gh-pr-progress.ts";
import { type RunStatusReading, readRunStatus } from "./gh-run-status.ts";
import type {
  GitHubWaitPort,
  PrOutcome,
  PrProgress,
  PrWaitResult,
  RunWaitResult,
  WaitObservation,
} from "./wait-types.ts";

const EVENT_LISTEN_TIMEOUT_EXIT_CODE = 8;
const LISTEN_EXIT_GRACE_SECONDS = 15;
// Invariant: each different set opens its own subscription, and an account holds at most 100:
// https://docs.github.com/en/integrations/how-tos/using-github-event-streams
const WATCHED_EVENTS = [
  "com.github.pull_request.check_suite.status.changed.v1",
  "com.github.pull_request.state.changed.v1",
  "com.github.pull_request.head.changed.v1",
  "com.github.pull_request.merge_conflict.v1",
  "com.github.pull_request.review.submitted.v1",
];
const FINAL_OUTCOMES: ReadonlySet<PrOutcome | undefined> = new Set(["merged", "closed"]);
const DEFAULT_CHECK_INTERVAL_SECONDS = 30;
const MISSED_EVENT_RECHECK_SECONDS = 90;
const MAX_CONSECUTIVE_FAILURES = 3;
const UNTIMED_LIMIT_BASE_DELAY_MS = 60_000;

const systemClock: ClockPort = {
  now: () => Date.now(),
  async sleep(ms, signal) {
    try {
      await delay(ms, undefined, signal === undefined ? {} : { signal });
    } catch (error) {
      throw new DiagnosticError("ABORTED", "Wait cancelled by caller signal.", undefined, {
        cause: error,
      });
    }
  },
};

type ListenResult =
  | { readonly outcome: "event"; readonly event: unknown }
  | { readonly outcome: "timeout" }
  | { readonly outcome: "unavailable"; readonly detail: string; readonly exitCode: number };

async function listenOnce(
  runner: GhRunner,
  request: {
    readonly resourceUrl: string;
    readonly events: readonly string[];
    readonly timeoutSeconds: number;
    readonly signal?: AbortSignal | undefined;
  },
): Promise<ListenResult> {
  const res = await runner.exec.execFile(
    runner.gh,
    [
      "event",
      "listen",
      "--resource",
      request.resourceUrl,
      "--event",
      request.events.join(","),
      "--timeout",
      `${request.timeoutSeconds}s`,
    ],
    {
      timeoutMs: Math.max(
        (request.timeoutSeconds + LISTEN_EXIT_GRACE_SECONDS) * MS_PER_SECOND,
        runner.timeoutMs,
      ),
      signal: request.signal,
    },
  );
  if (res.aborted) {
    throw new DiagnosticError("ABORTED", "Event listen cancelled by caller signal.");
  }
  if (res.exitCode === EVENT_LISTEN_TIMEOUT_EXIT_CODE || res.timedOut) {
    return { outcome: "timeout" };
  }
  if (res.exitCode !== 0) {
    const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${res.exitCode}`;
    return { outcome: "unavailable", detail, exitCode: res.exitCode };
  }
  const jsonLine = res.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.startsWith("{") && line.endsWith("}"));
  return {
    outcome: "event",
    event: jsonLine === undefined ? null : parseExternalJson(jsonLine, "gh event listen"),
  };
}

type PacedReading = { readonly kind: "changed" | "unchanged" } | UnavailableReading;

function createReadingPacer(intervalMs: number, subject: string) {
  let failures = 0;
  let untimedLimits = 0;
  return (reading: PacedReading, nowMs: number, deadlineMs: number): number => {
    if (reading.kind === "failed") {
      failures += 1;
      if (failures < MAX_CONSECUTIVE_FAILURES) {
        return intervalMs;
      }
      throw new DiagnosticError(
        "UPSTREAM_FAILED",
        `Reading the ${subject} failed ${failures} times in a row: ${reading.detail}`,
      );
    }
    failures = 0;
    if (reading.kind !== "limited") {
      untimedLimits = 0;
      return intervalMs;
    }
    const resumeAtMs =
      reading.resumeAtMs ?? nowMs + UNTIMED_LIMIT_BASE_DELAY_MS * 2 ** untimedLimits;
    untimedLimits += 1;
    if (resumeAtMs < deadlineMs) {
      return Math.max(intervalMs, resumeAtMs - nowMs);
    }
    throw new DiagnosticError(
      "UPSTREAM_FAILED",
      `GitHub rate limit reached; requests may resume at ${new Date(resumeAtMs).toISOString()}, after this wait would end.`,
      "Do other work until then, and do not retry in a loop.",
    );
  };
}

interface ObservedChange {
  readonly observedBy: WaitObservation;
  readonly event: unknown;
  readonly fallbackReason?: string | undefined;
  readonly fallbackAdvisory?: PreferredCapabilityAdvisory | undefined;
}

interface FallbackState {
  reason?: string | undefined;
  advisory?: PreferredCapabilityAdvisory | undefined;
}

function recordListenFallback(
  heard: ListenResult,
  state: FallbackState,
  onAdvisory?: ((advisory: PreferredCapabilityAdvisory) => void) | undefined,
): void {
  if (heard.outcome !== "unavailable") {
    state.reason = "The event listener returned no event.";
    return;
  }
  const classified = classifyEventListenFallback(heard.detail, heard.exitCode);
  if (classified.fallback) {
    state.advisory = classified.advisory;
    state.reason = heard.detail;
    onAdvisory?.(classified.advisory);
  }
}

function createChangeWaiter(
  runner: GhRunner,
  clock: ClockPort,
  target: { readonly repository: string; readonly signal?: AbortSignal | undefined },
  onAdvisory?: ((advisory: PreferredCapabilityAdvisory) => void) | undefined,
) {
  const fallback: FallbackState = {};
  return async (wait: {
    readonly prNumber: number | undefined;
    readonly pauseMs: number;
    readonly deadlineMs: number;
  }): Promise<ObservedChange> => {
    const remainingMs = () => Math.max(0, wait.deadlineMs - clock.now());
    if (fallback.reason === undefined && wait.prNumber !== undefined) {
      const heard = await listenOnce(runner, {
        resourceUrl: buildGitHubResourceUrl(target.repository, "pr", wait.prNumber),
        events: WATCHED_EVENTS,
        timeoutSeconds: Math.min(
          MISSED_EVENT_RECHECK_SECONDS,
          Math.ceil(remainingMs() / MS_PER_SECOND),
        ),
        signal: target.signal,
      });
      if (heard.outcome === "timeout") {
        return { observedBy: "status-check", event: null };
      }
      if (heard.outcome === "event" && heard.event !== null) {
        return { observedBy: "live-event", event: heard.event };
      }
      recordListenFallback(heard, fallback, onAdvisory);
    }
    await clock.sleep(Math.min(wait.pauseMs, remainingMs()), target.signal);
    return {
      observedBy: "status-check",
      event: null,
      ...(fallback.reason === undefined ? {} : { fallbackReason: fallback.reason }),
      ...(fallback.advisory === undefined ? {} : { fallbackAdvisory: fallback.advisory }),
    };
  };
}

interface TargetReading<State> {
  readonly reading: PacedReading;
  readonly state: State | undefined;
  readonly prNumber: number | undefined;
}

interface Watch<State> {
  readonly subject: string;
  readonly repository: string;
  readonly timeoutSeconds: number;
  readonly signal?: AbortSignal | undefined;
  readonly read: (request: ReadRequest) => Promise<TargetReading<State>>;
  readonly isDone: (state: State) => boolean;
}

interface WatchResult<State> extends Partial<ObservedChange> {
  readonly timedOut: boolean;
  readonly event: unknown;
  readonly state: State | undefined;
}

function toTimeoutWatchResult<State>(
  state: State | undefined,
  change: ObservedChange,
): WatchResult<State> {
  return {
    timedOut: true,
    event: null,
    state,
    ...(change.fallbackReason === undefined ? {} : { fallbackReason: change.fallbackReason }),
    ...(change.fallbackAdvisory === undefined ? {} : { fallbackAdvisory: change.fallbackAdvisory }),
  };
}

function createWatcher(
  runner: GhRunner,
  clock: ClockPort,
  intervalMs: number,
  onAdvisory?: ((advisory: PreferredCapabilityAdvisory) => void) | undefined,
) {
  return async <State>(watch: Watch<State>): Promise<WatchResult<State>> => {
    const deadlineMs = clock.now() + watch.timeoutSeconds * MS_PER_SECOND;
    const paceAfter = createReadingPacer(intervalMs, watch.subject);
    const waitForChange = createChangeWaiter(runner, clock, watch, onAdvisory);
    let change: ObservedChange = { observedBy: "first-read", event: null };

    for (;;) {
      const { reading, state, prNumber } = await watch.read({
        now: clock.now,
        deadlineMs,
        signal: watch.signal,
      });
      if (state !== undefined && watch.isDone(state)) {
        return { timedOut: false, state, ...change };
      }
      const nowMs = clock.now();
      if (nowMs >= deadlineMs) {
        return toTimeoutWatchResult(state, change);
      }
      const pauseMs = paceAfter(reading, nowMs, deadlineMs);
      change = await waitForChange({ prNumber, pauseMs, deadlineMs });
    }
  };
}

function createRunReader(
  runner: GhRunner,
  target: { readonly repository: string; readonly runId: number },
) {
  let last: Extract<RunStatusReading, { kind: "changed" }> | undefined;
  return async (request: ReadRequest): Promise<TargetReading<RunSummary>> => {
    const reading = await readRunStatus(runner, { ...request, ...target, etag: last?.etag });
    if (reading.kind === "changed") {
      last = reading;
    }
    const succeeded = reading.kind === "changed" || reading.kind === "unchanged";
    return { reading, state: last?.run, prNumber: succeeded ? last?.prNumber : undefined };
  };
}

function createPrReader(
  runner: GhRunner,
  target: { readonly repository: string; readonly prNumber: number },
) {
  let last: PrProgress | undefined;
  return async (request: ReadRequest): Promise<TargetReading<PrProgress>> => {
    const reading = await readPrProgress(runner, { ...request, ...target });
    if (reading.kind !== "changed") {
      return { reading, state: last, prNumber: undefined };
    }
    last = reading.progress;
    return { reading, state: last, prNumber: isStateDelayed(last) ? undefined : target.prNumber };
  };
}

export function createGitHubWaitPort(
  options: {
    readonly exec?: ExecPort | undefined;
    readonly clock?: ClockPort | undefined;
    readonly checkIntervalSeconds?: number | undefined;
    readonly onAdvisory?: ((advisory: PreferredCapabilityAdvisory) => void) | undefined;
  } = {},
): GitHubWaitPort {
  const runner = createGhRunner({ exec: options.exec });
  const intervalMs =
    (options.checkIntervalSeconds ?? DEFAULT_CHECK_INTERVAL_SECONDS) * MS_PER_SECOND;
  const watchUntilDone = createWatcher(
    runner,
    options.clock ?? systemClock,
    intervalMs,
    options.onAdvisory,
  );

  return {
    async awaitEvent(request) {
      const result = await listenOnce(runner, request);
      if (result.outcome === "timeout") {
        return { timedOut: true, event: null };
      }
      if (result.outcome === "unavailable") {
        throw formatGhFailure(["event"], result.detail);
      }
      return { timedOut: false, event: result.event };
    },

    async watchRun({ repository, runId, timeoutSeconds, signal }): Promise<RunWaitResult> {
      const { state: run, ...waited } = await watchUntilDone({
        subject: "workflow run",
        repository,
        timeoutSeconds,
        signal,
        read: createRunReader(runner, { repository, runId }),
        isDone: isRunCompleted,
      });
      return { ...waited, run };
    },

    async watchPr({ repository, prNumber, timeoutSeconds, signal }): Promise<PrWaitResult> {
      const { state: pullRequest, ...waited } = await watchUntilDone({
        subject: "pull request",
        repository,
        timeoutSeconds,
        signal,
        read: createPrReader(runner, { repository, prNumber }),
        isDone: (pr) => settlePr(pr) !== undefined,
      });
      const outcome = pullRequest && settlePr(pullRequest);
      // Why: waits for the same pull request share one subscription, so it goes only when nobody needs it.
      if (FINAL_OUTCOMES.has(outcome)) {
        await releaseSubscriptions(runner, {
          resourceUrl: buildGitHubResourceUrl(repository, "pr", prNumber),
          events: WATCHED_EVENTS,
          signal,
        });
      }
      return { ...waited, outcome, pullRequest };
    },

    readRunJobs: (request) => readRunJobs(runner, request),
    readPrStatus: (request) => readPrStatus(runner, request),
  };
}

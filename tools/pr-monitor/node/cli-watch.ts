import { DiagnosticError } from "@melodic-software/github-cli/src";

import type { CapabilityAdvisory, EventStreamResult, PrReadPort } from "../core/ports.ts";
import {
  createWatchTrack,
  parsePositiveIntFlag,
  parsePrNumberList,
  pendingPrNumbers,
  reduceWatchTrack,
  type WatchMode,
  type WatchTrackState,
} from "../core/settlement.ts";
import {
  type CliRuntime,
  emitJson,
  failUsage,
  loadPolicy,
  parseStrictFlags,
  requireGh,
  requireRepoFlag,
} from "./cli-handlers.ts";
import { EXIT_PRECONDITION, formatAdvisory } from "./preflight.ts";

const EXIT_INTERRUPTED = 130;

interface WatchRequest {
  readonly repo: string;
  readonly prNumbers: readonly number[];
  readonly mode: WatchMode;
  readonly timeoutSec: number;
  readonly intervalSec: number;
  readonly eventRecheckSec: number;
  readonly json: boolean;
}

interface WatchTransportState {
  transport: "event-stream" | "etag-304-polling";
  readonly advisories: CapabilityAdvisory[];
}

interface WatchLoopOutcome {
  readonly track: WatchTrackState;
  readonly transport: "event-stream" | "etag-304-polling";
  readonly advisories: readonly CapabilityAdvisory[];
  readonly interrupted: boolean;
}

const isAbortLike = (error: unknown): boolean =>
  (error instanceof DiagnosticError && error.code === "ABORTED") ||
  (error instanceof Error && error.name === "AbortError");

async function refreshPending(
  state: WatchTrackState,
  repo: string,
  prRead: PrReadPort,
  signal: AbortSignal,
): Promise<WatchTrackState> {
  let next = state;
  for (const prNumber of pendingPrNumbers(state)) {
    if (signal.aborted || next.status === "settled") {
      break;
    }
    next = reduceWatchTrack(next, await prRead.readPrSnapshot(repo, prNumber, signal));
  }
  return next;
}

async function parseWatchRequest(
  args: readonly string[],
  rt: CliRuntime,
): Promise<WatchRequest | undefined> {
  const flags = parseStrictFlags(args, {
    repo: { type: "string" },
    pr: { type: "string" },
    mode: { type: "string" },
    timeout: { type: "string" },
    interval: { type: "string" },
    policy: { type: "string" },
    json: { type: "boolean", default: false },
  });
  const repo = requireRepoFlag(flags.repo, "watch", rt);
  if (repo === undefined) {
    return undefined;
  }
  const prNumbers = typeof flags.pr === "string" ? parsePrNumberList(flags.pr) : undefined;
  if (prNumbers === undefined) {
    failUsage(rt, "watch requires --pr <n>[,<n>...] with positive integers");
    return undefined;
  }
  const modeRaw = typeof flags.mode === "string" ? flags.mode : "all";
  if (modeRaw !== "any" && modeRaw !== "all") {
    failUsage(rt, 'watch --mode must be "any" or "all"');
    return undefined;
  }
  const policy = await loadPolicy(
    typeof flags.policy === "string" ? flags.policy : undefined,
    rt.policy,
  );
  const timeoutSec =
    typeof flags.timeout === "string"
      ? parsePositiveIntFlag(flags.timeout)
      : policy.defaultTimeoutSeconds;
  if (timeoutSec === undefined) {
    failUsage(rt, "watch --timeout must be a positive integer");
    return undefined;
  }
  const intervalSec =
    typeof flags.interval === "string"
      ? parsePositiveIntFlag(flags.interval)
      : policy.polling.defaultIntervalSeconds;
  if (
    intervalSec === undefined ||
    intervalSec < policy.polling.minIntervalSeconds ||
    intervalSec > policy.polling.maxIntervalSeconds
  ) {
    failUsage(
      rt,
      `watch --interval must be an integer in [${policy.polling.minIntervalSeconds}, ${policy.polling.maxIntervalSeconds}]`,
    );
    return undefined;
  }
  return {
    repo,
    prNumbers,
    mode: modeRaw,
    timeoutSec,
    intervalSec,
    eventRecheckSec: policy.polling.eventRecheckSeconds,
    json: Boolean(flags.json),
  };
}

async function racePendingListeners(
  req: WatchRequest,
  pending: readonly number[],
  timeoutSeconds: number,
  parentSignal: AbortSignal,
  rt: CliRuntime,
): Promise<EventStreamResult> {
  const cycle = new AbortController();
  const forwardAbort = (): void => cycle.abort();
  parentSignal.addEventListener("abort", forwardAbort, { once: true });
  const listeners = pending.map((prNumber) =>
    rt.eventStream.listen({
      repository: req.repo,
      prNumber,
      timeoutSeconds,
      signal: cycle.signal,
    }),
  );
  try {
    return await Promise.race(listeners);
  } finally {
    cycle.abort();
    parentSignal.removeEventListener("abort", forwardAbort);
    await Promise.allSettled(listeners);
  }
}

interface WatchCycleContext {
  readonly req: WatchRequest;
  readonly deadlineMs: number;
  readonly state: WatchTransportState;
  readonly signal: AbortSignal;
  readonly rt: CliRuntime;
}

async function waitForNextCycle(ctx: WatchCycleContext, pending: readonly number[]): Promise<void> {
  const { req, deadlineMs, state, signal, rt } = ctx;
  const intervalMs = req.intervalSec * 1_000;
  const remainingMs = Math.max(0, deadlineMs - rt.clock.now());
  if (state.transport !== "event-stream" || pending.length === 0) {
    await rt.clock.sleep(Math.min(intervalMs, remainingMs), signal);
    return;
  }
  const listenSec = Math.min(req.eventRecheckSec, Math.max(1, Math.ceil(remainingMs / 1_000)));
  const heard = await racePendingListeners(req, pending, listenSec, signal, rt);
  if (heard.kind === "event" && heard.event !== null) {
    return;
  }
  if (heard.kind === "unavailable" && heard.fallback) {
    state.transport = "etag-304-polling";
    if (heard.advisory !== undefined && state.advisories.length === 0) {
      state.advisories.push(heard.advisory);
      rt.stderr(`${formatAdvisory(heard.advisory)}\n`);
    }
  }
  if (heard.kind !== "timeout") {
    await rt.clock.sleep(Math.min(intervalMs, Math.max(0, deadlineMs - rt.clock.now())), signal);
  }
}

async function runWatchLoop(req: WatchRequest, rt: CliRuntime): Promise<WatchLoopOutcome> {
  const controller = new AbortController();
  let interrupted = false;
  const onSignal = (): void => {
    interrupted = true;
    controller.abort();
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);
  const deadlineMs = rt.clock.now() + req.timeoutSec * 1_000;
  const deadlineTimer = setTimeout(() => controller.abort(), req.timeoutSec * 1_000);
  deadlineTimer.unref?.();

  let track = createWatchTrack(req.prNumbers, req.mode);
  const state: WatchTransportState = { transport: "event-stream", advisories: [] };
  const ctx: WatchCycleContext = { req, deadlineMs, state, signal: controller.signal, rt };
  try {
    track = await refreshPending(track, req.repo, rt.prRead, controller.signal);
    while (
      track.status === "watching" &&
      !controller.signal.aborted &&
      rt.clock.now() < deadlineMs
    ) {
      await waitForNextCycle(ctx, pendingPrNumbers(track));
      if (controller.signal.aborted) {
        break;
      }
      track = await refreshPending(track, req.repo, rt.prRead, controller.signal);
    }
  } catch (error) {
    if (!controller.signal.aborted || !isAbortLike(error)) {
      throw error;
    }
  } finally {
    clearTimeout(deadlineTimer);
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
  }
  return { track, transport: state.transport, advisories: state.advisories, interrupted };
}

export async function handleWatch(args: readonly string[], rt: CliRuntime): Promise<number> {
  const req = await parseWatchRequest(args, rt);
  if (req === undefined || !(await requireGh(rt, req.json))) {
    return EXIT_PRECONDITION;
  }
  const { track, transport, advisories, interrupted } = await runWatchLoop(req, rt);
  const timedOut = track.status !== "settled";
  const pullRequests = Object.values(track.entries)
    .sort((a, b) => a.prNumber - b.prNumber)
    .map((entry) => ({
      number: entry.prNumber,
      outcome: entry.outcome,
      settled: entry.settled,
      url: entry.snapshot?.url ?? "",
      title: entry.snapshot?.title ?? "",
    }));
  const triggerPrs = track.status === "settled" ? track.triggerPrs : [];
  if (req.json) {
    emitJson(rt, {
      ok: !timedOut,
      timedOut,
      repository: req.repo,
      mode: req.mode,
      transport,
      triggerPrs,
      pullRequests,
      advisories,
    });
  } else {
    const line = pullRequests.map((item) => `#${item.number}=${item.outcome}`).join(", ");
    rt.stdout(`watch: ${timedOut ? "timed-out" : "settled"} (${line})\n`);
  }
  if (interrupted && timedOut) {
    return EXIT_INTERRUPTED;
  }
  return timedOut ? 1 : 0;
}

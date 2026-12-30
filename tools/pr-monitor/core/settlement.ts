import type { PrSnapshot } from "./ports.ts";

export type PrOutcome =
  | "merged"
  | "closed"
  | "checks-failed"
  | "changes-requested"
  | "merge-conflict"
  | "ready"
  | "pending";

export type WatchMode = "any" | "all";

export interface PrTrackEntry {
  readonly prNumber: number;
  readonly outcome: PrOutcome;
  readonly settled: boolean;
  readonly snapshot?: PrSnapshot | undefined;
}

interface WatchTrackBase {
  readonly mode: WatchMode;
  readonly entries: Readonly<Record<number, PrTrackEntry>>;
  readonly settledCount: number;
  readonly totalCount: number;
}

export type WatchTrackState =
  | (WatchTrackBase & { readonly status: "watching" })
  | (WatchTrackBase & { readonly status: "settled"; readonly triggerPrs: readonly number[] });

const REPO_PATTERN =
  /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}\/(?:\.[A-Za-z0-9_-][A-Za-z0-9._-]{0,98}|[A-Za-z0-9][A-Za-z0-9._-]{0,99})$/;
const SHA_PATTERN = /^[0-9a-fA-F]{7,40}$/;
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;

export const isValidRepoName = (repo: string): boolean =>
  REPO_PATTERN.test(repo) && !repo.includes("..");
export const isValidCommitSha = (sha: string): boolean => SHA_PATTERN.test(sha);

export function parsePositiveIntFlag(raw: string): number | undefined {
  const trimmed = raw.trim();
  if (!POSITIVE_INT_PATTERN.test(trimmed)) {
    return undefined;
  }
  const value = Number(trimmed);
  return Number.isSafeInteger(value) && value >= 1 ? value : undefined;
}

export function parsePrNumberList(raw: string): readonly number[] | undefined {
  const unique = new Set<number>();
  for (const part of raw.split(",")) {
    const parsed = parsePositiveIntFlag(part);
    if (parsed === undefined) {
      return undefined;
    }
    unique.add(parsed);
  }
  return unique.size > 0 ? [...unique].sort((a, b) => a - b) : undefined;
}

/** Strict priority: merged/closed > merge-conflict > checks-failed > changes-requested > pending > ready. */
export function classifyPrOutcome(snapshot: PrSnapshot): PrOutcome {
  if (snapshot.state === "MERGED") {
    return "merged";
  }
  if (snapshot.state === "CLOSED") {
    return "closed";
  }
  if (snapshot.mergeState === "DIRTY") {
    return "merge-conflict";
  }
  if (snapshot.checks.some((check) => check.state === "failed")) {
    return "checks-failed";
  }
  if (snapshot.reviewDecision === "CHANGES_REQUESTED" || snapshot.unresolvedThreads > 0) {
    return "changes-requested";
  }
  if (
    snapshot.checks.some((check) => check.state === "pending") ||
    snapshot.isInMergeQueue ||
    snapshot.mergeState === "UNKNOWN"
  ) {
    return "pending";
  }
  return "ready";
}

export const isSettledOutcome = (outcome: PrOutcome): boolean => outcome !== "pending";

export function createWatchTrack(prNumbers: readonly number[], mode: WatchMode): WatchTrackState {
  const sorted = [...new Set(prNumbers)].sort((a, b) => a - b);
  if (sorted.length === 0) {
    throw new Error("watch track requires at least one pull request number");
  }
  const entries: Record<number, PrTrackEntry> = {};
  for (const prNumber of sorted) {
    entries[prNumber] = { prNumber, outcome: "pending", settled: false };
  }
  return { status: "watching", mode, entries, settledCount: 0, totalCount: sorted.length };
}

export function reduceWatchTrack(state: WatchTrackState, snapshot: PrSnapshot): WatchTrackState {
  if (state.entries[snapshot.number] === undefined) {
    return state;
  }
  const outcome = classifyPrOutcome(snapshot);
  const nextEntries: Record<number, PrTrackEntry> = {
    ...state.entries,
    [snapshot.number]: {
      prNumber: snapshot.number,
      outcome,
      settled: isSettledOutcome(outcome),
      snapshot,
    },
  };
  const triggerPrs = Object.values(nextEntries)
    .filter((entry) => entry.settled)
    .map((entry) => entry.prNumber)
    .sort((a, b) => a - b);
  const settledCount = triggerPrs.length;
  const reachedGoal = state.mode === "any" ? settledCount >= 1 : settledCount === state.totalCount;
  return reachedGoal
    ? {
        status: "settled",
        mode: state.mode,
        entries: nextEntries,
        settledCount,
        totalCount: state.totalCount,
        triggerPrs,
      }
    : {
        status: "watching",
        mode: state.mode,
        entries: nextEntries,
        settledCount,
        totalCount: state.totalCount,
      };
}

export function pendingPrNumbers(state: WatchTrackState): readonly number[] {
  return Object.values(state.entries)
    .filter((entry) => !entry.settled)
    .map((entry) => entry.prNumber)
    .sort((a, b) => a - b);
}

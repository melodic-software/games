import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { defaultPolicy, parsePolicy } from "./policy.ts";
import type {
  PrCheckItem,
  PrCheckState,
  PrLifecycleState,
  PrMergeState,
  PrReviewDecision,
  PrSnapshot,
} from "./ports.ts";
import {
  classifyPrOutcome,
  createWatchTrack,
  isSettledOutcome,
  isValidCommitSha,
  isValidRepoName,
  type PrOutcome,
  parsePositiveIntFlag,
  parsePrNumberList,
  reduceWatchTrack,
  type WatchMode,
} from "./settlement.ts";

const LIFECYCLES: readonly PrLifecycleState[] = ["OPEN", "CLOSED", "MERGED"];
const MERGE_STATES: readonly PrMergeState[] = [
  "CLEAN",
  "DIRTY",
  "BLOCKED",
  "BEHIND",
  "UNSTABLE",
  "DRAFT",
  "UNKNOWN",
  "HAS_HOOKS",
];
const REVIEW_DECISIONS: readonly PrReviewDecision[] = [
  "APPROVED",
  "CHANGES_REQUESTED",
  "REVIEW_REQUIRED",
  "NONE",
];
const CHECK_STATES: readonly PrCheckState[] = ["passed", "failed", "pending"];

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function pick<T>(rng: () => number, items: readonly T[]): T {
  const chosen = items[Math.floor(rng() * items.length)];
  assert.ok(chosen !== undefined);
  return chosen;
}

function randomSnapshot(rng: () => number, prNumber: number): PrSnapshot {
  const checkCount = Math.floor(rng() * 5);
  const checks: PrCheckItem[] = Array.from({ length: checkCount }, (_, idx) => {
    const state = pick(rng, CHECK_STATES);
    return {
      name: `check-${idx}`,
      state,
      conclusion: state === "pending" ? null : state === "failed" ? "failure" : "success",
      url: `https://example.test/checks/${idx}`,
      isRequired: rng() > 0.5,
    };
  });
  return {
    number: prNumber,
    title: `PR ${prNumber}`,
    state: pick(rng, LIFECYCLES),
    isDraft: rng() > 0.7,
    headSha: "abcdef1234567",
    url: `https://github.com/acme/demo/pull/${prNumber}`,
    mergeState: pick(rng, MERGE_STATES),
    reviewDecision: pick(rng, REVIEW_DECISIONS),
    unresolvedThreads: rng() > 0.7 ? Math.floor(rng() * 3) + 1 : 0,
    isInMergeQueue: rng() > 0.8,
    hasAutoMerge: rng() > 0.5,
    checks,
  };
}

function* shrinkSnapshot(snap: PrSnapshot): Generator<PrSnapshot> {
  if (snap.checks.length > 0) {
    yield { ...snap, checks: snap.checks.slice(0, Math.floor(snap.checks.length / 2)) };
    yield { ...snap, checks: snap.checks.slice(1) };
  }
  if (snap.unresolvedThreads > 0) {
    yield { ...snap, unresolvedThreads: 0 };
  }
  if (snap.isInMergeQueue) {
    yield { ...snap, isInMergeQueue: false };
  }
  if (snap.mergeState !== "CLEAN") {
    yield { ...snap, mergeState: "CLEAN" };
  }
  if (snap.reviewDecision !== "NONE") {
    yield { ...snap, reviewDecision: "NONE" };
  }
  if (snap.state !== "OPEN") {
    yield { ...snap, state: "OPEN" };
  }
}

function checkProperty<T>(
  name: string,
  cases: readonly T[],
  shrink: (value: T) => Iterable<T>,
  predicate: (value: T) => boolean,
): void {
  for (const sample of cases) {
    if (predicate(sample)) {
      continue;
    }
    let minimal = sample;
    let shrunk = true;
    while (shrunk) {
      shrunk = false;
      for (const candidate of shrink(minimal)) {
        if (!predicate(candidate)) {
          minimal = candidate;
          shrunk = true;
          break;
        }
      }
    }
    assert.fail(`property "${name}" failed; shrunk counterexample: ${JSON.stringify(minimal)}`);
  }
}

function expectedPriorityOutcome(snap: PrSnapshot): PrOutcome {
  if (snap.state === "MERGED") {
    return "merged";
  }
  if (snap.state === "CLOSED") {
    return "closed";
  }
  if (snap.mergeState === "DIRTY") {
    return "merge-conflict";
  }
  if (snap.checks.some((c) => c.state === "failed")) {
    return "checks-failed";
  }
  if (snap.reviewDecision === "CHANGES_REQUESTED" || snap.unresolvedThreads > 0) {
    return "changes-requested";
  }
  if (
    snap.checks.some((c) => c.state === "pending") ||
    snap.isInMergeQueue ||
    snap.mergeState === "UNKNOWN"
  ) {
    return "pending";
  }
  return "ready";
}

test("Narrow-PBT: classifyPrOutcome is total, deterministic, and honors strict priority lattice", () => {
  const rng = mulberry32(20261230);
  const samples = Array.from({ length: 300 }, (_, idx) => randomSnapshot(rng, (idx % 20) + 1));

  checkProperty("strict priority ordering + determinism", samples, shrinkSnapshot, (snap) => {
    const first = classifyPrOutcome(snap);
    const second = classifyPrOutcome(snap);
    if (first !== second) {
      return false;
    }
    const expected = expectedPriorityOutcome(snap);
    if (first !== expected) {
      return false;
    }
    if (snap.state === "OPEN" && snap.mergeState === "DIRTY") {
      return first === "merge-conflict";
    }
    if (
      snap.state === "OPEN" &&
      snap.mergeState !== "DIRTY" &&
      snap.checks.some((c) => c.state === "failed")
    ) {
      return first === "checks-failed";
    }
    return true;
  });

  const complex = randomSnapshot(mulberry32(7), 1);
  assert.ok([...shrinkSnapshot({ ...complex, unresolvedThreads: 2 })].length >= 1);
});

interface SequenceCase {
  readonly mode: WatchMode;
  readonly prNumbers: readonly number[];
  readonly updates: readonly PrSnapshot[];
}

function* shrinkSequence(seq: SequenceCase): Generator<SequenceCase> {
  if (seq.updates.length > 1) {
    yield { ...seq, updates: seq.updates.slice(0, seq.updates.length - 1) };
    yield { ...seq, updates: seq.updates.slice(1) };
  }
}

function matchesExpectedTrack(
  track: ReturnType<typeof createWatchTrack>,
  latest: ReadonlyMap<number, PrOutcome>,
  seq: SequenceCase,
): boolean {
  const settledPrs = [...latest.entries()]
    .filter(([, outcome]) => isSettledOutcome(outcome))
    .map(([num]) => num)
    .sort((a, b) => a - b);
  if (track.settledCount !== settledPrs.length) {
    return false;
  }
  const shouldSettle =
    seq.mode === "any" ? settledPrs.length >= 1 : settledPrs.length === seq.prNumbers.length;
  if ((track.status === "settled") !== shouldSettle) {
    return false;
  }
  return (
    track.status !== "settled" || JSON.stringify(track.triggerPrs) === JSON.stringify(settledPrs)
  );
}

test("Narrow-PBT: multi-PR reducer honors any/all settlement monotonicity", () => {
  const rng = mulberry32(424242);
  const sequences: SequenceCase[] = Array.from({ length: 120 }, (_, idx) => {
    const mode: WatchMode = idx % 2 === 0 ? "all" : "any";
    const count = (idx % 4) + 1;
    const prNumbers = Array.from({ length: count }, (_, offset) => 10 + offset);
    const updates = Array.from({ length: 8 }, () => randomSnapshot(rng, pick(rng, prNumbers)));
    return { mode, prNumbers, updates };
  });

  checkProperty("any/all settlement contract", sequences, shrinkSequence, (seq) => {
    let track = createWatchTrack(seq.prNumbers, seq.mode);
    const latest = new Map<number, PrOutcome>(seq.prNumbers.map((num) => [num, "pending"]));
    for (const update of seq.updates) {
      track = reduceWatchTrack(track, update);
      latest.set(update.number, classifyPrOutcome(update));
      if (!matchesExpectedTrack(track, latest, seq)) {
        return false;
      }
    }
    return true;
  });
});

test("policy & validators: schema example parses cleanly and strict validators reject malformed input", () => {
  const examplePath = join(
    import.meta.dirname,
    "../schemas/examples/pr-monitor-policy.example.json",
  );
  const parsed = parsePolicy(JSON.parse(readFileSync(examplePath, "utf8")));
  assert.deepEqual(parsed, defaultPolicy());

  assert.throws(() => parsePolicy({ polling: { minIntervalSeconds: 60, maxIntervalSeconds: 30 } }));
  assert.throws(() => parsePolicy({ annotations: { defaultLevels: [] } }));
  assert.throws(() => parsePolicy({ logs: { stripAnsi: "yes" } }));

  assert.deepEqual(parsePrNumberList("12,10,12,11"), [10, 11, 12]);
  assert.equal(parsePrNumberList("0"), undefined);
  assert.equal(parsePrNumberList("-5"), undefined);
  assert.equal(parsePrNumberList("10,abc"), undefined);
  assert.equal(parsePrNumberList("10,"), undefined);

  assert.equal(parsePositiveIntFlag("42"), 42);
  assert.equal(parsePositiveIntFlag("0"), undefined);
  assert.equal(parsePositiveIntFlag("1.5"), undefined);
  assert.equal(parsePositiveIntFlag("12px"), undefined);

  assert.equal(isValidRepoName("acme/demo-app"), true);
  assert.equal(isValidRepoName("../escape"), false);
  assert.equal(isValidRepoName("no-slash"), false);

  assert.equal(isValidCommitSha("abc1234"), true);
  assert.equal(isValidCommitSha("0123456789abcdef0123456789abcdef01234567"), true);
  assert.equal(isValidCommitSha("123456"), false);
  assert.equal(isValidCommitSha("zzzzzzz"), false);
});

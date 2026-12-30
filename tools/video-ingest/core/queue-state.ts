export type QueueItemState =
  | { readonly kind: "pending" }
  | { readonly kind: "in_progress"; readonly claimedBy: string; readonly claimedAt: string }
  | {
      readonly kind: "awaiting_captions";
      readonly nextCheckAt: string;
      readonly deadlineAt: string;
    }
  | { readonly kind: "complete"; readonly completedAt: string; readonly note?: string }
  | { readonly kind: "failed"; readonly failedAt: string; readonly error: string }
  | { readonly kind: "skipped"; readonly skippedAt: string; readonly reason: string };

export interface QueueItem {
  readonly index: number;
  readonly queueKey: string;
  readonly sourceUrl: string;
  readonly state: QueueItemState;
}
export type QueueEvent =
  | { readonly type: "claim"; readonly claimedBy: string; readonly at: string }
  | { readonly type: "complete"; readonly at: string; readonly note?: string }
  | { readonly type: "fail"; readonly at: string; readonly error: string }
  | { readonly type: "hold_captions"; readonly nextCheckAt: string; readonly deadlineAt: string }
  | { readonly type: "recheck_pending"; readonly nextCheckAt: string }
  | { readonly type: "resume_captions" }
  | { readonly type: "reclaim_stale"; readonly now: string; readonly staleDays: number }
  | { readonly type: "reset" }
  | { readonly type: "skip"; readonly at: string; readonly reason: string };

export type QueueTransition =
  { readonly ok: true; readonly item: QueueItem } | { readonly ok: false; readonly reason: string };

export interface QueueCandidate {
  readonly item: QueueItem;
  readonly recheck: boolean;
}

const MS_PER_DAY = 86_400_000;
const ok = (item: QueueItem, state: QueueItemState): QueueTransition => ({
  ok: true,
  item: { ...item, state },
});
const reject = (action: string, kind: QueueItemState["kind"]): QueueTransition => ({
  ok: false,
  reason: `cannot ${action} item in state "${kind}"`,
});

function parseEpoch(iso: string): number {
  const epoch = Date.parse(iso);
  if (!Number.isFinite(epoch)) {
    throw new Error(`Invalid ISO timestamp "${iso}"`);
  }
  return epoch;
}

export function createQueueItem(index: number, queueKey: string, sourceUrl: string): QueueItem {
  if (!Number.isInteger(index) || index < 1) {
    throw new Error("Queue item index must be a positive integer");
  }
  return { index, queueKey, sourceUrl, state: { kind: "pending" } };
}

function reclaimStale(item: QueueItem, now: string, staleDays: number): QueueTransition {
  if (item.state.kind !== "in_progress") {
    return reject("reclaim_stale", item.state.kind);
  }
  return parseEpoch(now) - parseEpoch(item.state.claimedAt) >= staleDays * MS_PER_DAY
    ? ok(item, { kind: "pending" })
    : { ok: false, reason: "claim is not stale yet" };
}

function completeItem(item: QueueItem, at: string, note: string | undefined): QueueTransition {
  if (item.state.kind !== "in_progress") {
    return reject("complete", item.state.kind);
  }
  const next: QueueItemState =
    note === undefined
      ? { kind: "complete", completedAt: at }
      : { kind: "complete", completedAt: at, note };
  return ok(item, next);
}

function requireKind(
  item: QueueItem,
  expected: QueueItemState["kind"],
  action: string,
  next: QueueItemState,
): QueueTransition {
  return item.state.kind === expected ? ok(item, next) : reject(action, item.state.kind);
}

export function transitionQueueItem(item: QueueItem, event: QueueEvent): QueueTransition {
  switch (event.type) {
    case "claim":
      return requireKind(item, "pending", "claim", {
        kind: "in_progress",
        claimedBy: event.claimedBy,
        claimedAt: event.at,
      });
    case "complete":
      return completeItem(item, event.at, event.note);
    case "fail":
      return requireKind(item, "in_progress", "fail", {
        kind: "failed",
        failedAt: event.at,
        error: event.error,
      });
    case "hold_captions":
      return requireKind(item, "in_progress", "hold_captions", {
        kind: "awaiting_captions",
        nextCheckAt: event.nextCheckAt,
        deadlineAt: event.deadlineAt,
      });
    case "recheck_pending":
      return item.state.kind === "awaiting_captions"
        ? ok(item, { ...item.state, nextCheckAt: event.nextCheckAt })
        : reject("recheck_pending", item.state.kind);
    case "resume_captions":
      return requireKind(item, "awaiting_captions", "resume_captions", { kind: "pending" });
    case "reclaim_stale":
      return reclaimStale(item, event.now, event.staleDays);
    case "reset":
      return requireKind(item, "failed", "reset", { kind: "pending" });
    case "skip":
      return requireKind(item, "pending", "skip", {
        kind: "skipped",
        skippedAt: event.at,
        reason: event.reason,
      });
  }
}

export function selectNextClaimable(
  items: readonly QueueItem[],
  nowIso: string,
): QueueCandidate | undefined {
  const nowEpoch = parseEpoch(nowIso);
  for (const item of [...items].sort((a, b) => a.index - b.index)) {
    if (item.state.kind === "pending") {
      return { item, recheck: false };
    }
    if (item.state.kind === "awaiting_captions" && parseEpoch(item.state.nextCheckAt) <= nowEpoch) {
      return { item, recheck: true };
    }
  }
  return undefined;
}

export function findStaleClaims(
  items: readonly QueueItem[],
  nowIso: string,
  staleDays: number,
): readonly QueueItem[] {
  const threshold = parseEpoch(nowIso) - staleDays * MS_PER_DAY;
  return items.filter(
    (item) => item.state.kind === "in_progress" && parseEpoch(item.state.claimedAt) <= threshold,
  );
}

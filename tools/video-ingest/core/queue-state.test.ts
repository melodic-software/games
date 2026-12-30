import assert from "node:assert/strict";
import test from "node:test";

import {
  createQueueItem,
  findStaleClaims,
  selectNextClaimable,
  transitionQueueItem,
} from "./queue-state.ts";

test("queue state machine enforces full valid lifecycle transitions", () => {
  const item = createQueueItem(1, "abc123", "https://example.invalid/watch?v=abc123");
  const claimed = transitionQueueItem(item, {
    type: "claim",
    claimedBy: "worker-1",
    at: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(claimed.ok, true);
  if (!claimed.ok) {
    return;
  }

  const held = transitionQueueItem(claimed.item, {
    type: "hold_captions",
    nextCheckAt: "2026-01-01T02:00:00.000Z",
    deadlineAt: "2026-01-02T00:00:00.000Z",
  });
  assert.equal(held.ok, true);
  if (!held.ok) {
    return;
  }

  const rechecked = transitionQueueItem(held.item, {
    type: "recheck_pending",
    nextCheckAt: "2026-01-01T04:00:00.000Z",
  });
  assert.equal(rechecked.ok, true);
  if (!rechecked.ok) {
    return;
  }

  const resumed = transitionQueueItem(rechecked.item, { type: "resume_captions" });
  assert.equal(resumed.ok, true);
  if (!resumed.ok) {
    return;
  }
  assert.equal(resumed.item.state.kind, "pending");

  const reClaimed = transitionQueueItem(resumed.item, {
    type: "claim",
    claimedBy: "worker-2",
    at: "2026-01-01T05:00:00.000Z",
  });
  assert.equal(reClaimed.ok, true);
  if (!reClaimed.ok) {
    return;
  }

  const done = transitionQueueItem(reClaimed.item, {
    type: "complete",
    at: "2026-01-01T05:10:00.000Z",
    note: "ok",
  });
  assert.equal(done.ok, true);
  if (!done.ok) {
    return;
  }
  assert.equal(done.item.state.kind, "complete");

  const invalid = transitionQueueItem(done.item, {
    type: "claim",
    claimedBy: "worker-3",
    at: "2026-01-01T06:00:00.000Z",
  });
  assert.equal(invalid.ok, false);
});

test("stale claim reclamation rejects fresh claims and reclaims expired ones", () => {
  const item = createQueueItem(2, "xyz", "https://example.invalid/watch?v=xyz");
  const claimed = transitionQueueItem(item, {
    type: "claim",
    claimedBy: "worker-1",
    at: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(claimed.ok, true);
  if (!claimed.ok) {
    return;
  }

  const tooEarly = transitionQueueItem(claimed.item, {
    type: "reclaim_stale",
    now: "2026-01-05T00:00:00.000Z",
    staleDays: 7,
  });
  assert.equal(tooEarly.ok, false);

  const staleList = findStaleClaims([claimed.item], "2026-01-09T00:00:00.000Z", 7);
  assert.equal(staleList.length, 1);

  const reclaimed = transitionQueueItem(claimed.item, {
    type: "reclaim_stale",
    now: "2026-01-09T00:00:00.000Z",
    staleDays: 7,
  });
  assert.equal(reclaimed.ok, true);
  if (reclaimed.ok) {
    assert.equal(reclaimed.item.state.kind, "pending");
  }
});

test("selectNextClaimable orders FIFO and schedules due caption rechecks", () => {
  const row1 = createQueueItem(1, "k1", "https://example.invalid/1");
  const row2 = createQueueItem(2, "k2", "https://example.invalid/2");
  const row1Claimed = transitionQueueItem(row1, {
    type: "claim",
    claimedBy: "w",
    at: "2026-01-01T00:00:00.000Z",
  });
  assert.equal(row1Claimed.ok, true);
  if (!row1Claimed.ok) {
    return;
  }
  const row1Held = transitionQueueItem(row1Claimed.item, {
    type: "hold_captions",
    nextCheckAt: "2026-01-01T03:00:00.000Z",
    deadlineAt: "2026-01-02T00:00:00.000Z",
  });
  assert.equal(row1Held.ok, true);
  if (!row1Held.ok) {
    return;
  }

  const beforeDue = selectNextClaimable([row2, row1Held.item], "2026-01-01T01:00:00.000Z");
  assert.equal(beforeDue?.item.index, 2);
  assert.equal(beforeDue?.recheck, false);

  const afterDue = selectNextClaimable([row2, row1Held.item], "2026-01-01T03:30:00.000Z");
  assert.equal(afterDue?.item.index, 1);
  assert.equal(afterDue?.recheck, true);
});

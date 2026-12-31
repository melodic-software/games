import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { GitWorkspacesResult } from "./porcelain.ts";
import { toPreflightWorkspaceProbeV1, WORKSPACE_PROBE_SCHEMA_VERSION } from "./preflight.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildRandomTargetResult(
  rng: () => number,
  index: number,
): { readonly result: GitWorkspacesResult; readonly expectedFailures: number } {
  const online = rng() > 0.3;
  const truncated = online && rng() > 0.5;
  const expectedFailures = (online ? 0 : 1) + (truncated ? 1 : 0);
  const workspaces = online
    ? [
        {
          path: "/srv/repos/github.com/acme/demo-app",
          repoSlug: "acme/demo-app",
          branch: "feat/x",
          ahead: 1,
          behind: 0,
          dirtyCount: 1,
          isDetached: false,
          isWorktree: false,
        },
        {
          path: "/srv/repos/github.com/acme/other-app",
          repoSlug: "acme/other-app",
          branch: "feat/y",
          ahead: 0,
          behind: 0,
          dirtyCount: 1,
          isDetached: false,
          isWorktree: false,
        },
      ]
    : [];
  return {
    expectedFailures,
    result: {
      target: `host-${index}`,
      online,
      durationMs: 10,
      ...(online ? {} : { error: "connection refused" }),
      truncated,
      scannedCount: workspaces.length,
      failedCount: 0,
      workspaces,
    },
  };
}

describe("preflight-v1 Narrow-PBT", () => {
  it("always emits schemaVersion preflight.workspace-probe.v1 and captures offline/truncated targets in failures", () => {
    const rng = mulberry32(0xabcdef01);

    for (let trial = 0; trial < 80; trial += 1) {
      const targetCount = 1 + Math.floor(rng() * 5);
      const results: GitWorkspacesResult[] = [];
      let expectedFailures = 0;

      for (let i = 0; i < targetCount; i += 1) {
        const built = buildRandomTargetResult(rng, i);
        results.push(built.result);
        expectedFailures += built.expectedFailures;
      }

      const out = toPreflightWorkspaceProbeV1(results, {
        repoSlugFilter: "acme/demo-app",
        maxRepos: 50,
      });
      assert.equal(out.schemaVersion, WORKSPACE_PROBE_SCHEMA_VERSION);
      assert.equal(out.failures.length, expectedFailures);
      for (const ws of out.workspaces) {
        assert.equal(ws.repoSlug, "acme/demo-app");
      }
    }
  });
});

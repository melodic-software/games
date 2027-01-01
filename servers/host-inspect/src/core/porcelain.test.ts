import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parsePorcelainBlock, TRUNCATED_MARKER } from "./porcelain.ts";
import { parseRemoteOutput } from "./workspace-remote-parse.ts";

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function buildRemoteFixture(rng: () => number, repoCount: number, hasMarker: boolean): string {
  const lines: string[] = [];
  for (let i = 0; i < repoCount; i += 1) {
    const repoPath = `/srv/repos/acme/repo-${i}`;
    const dirtyCount = Math.floor(rng() * 8);
    for (let d = 0; d < dirtyCount; d += 1) {
      lines.push(`===DIRTY===\t${repoPath}\t? file-${d}.txt`);
    }
    lines.push(
      `===REPO===\t${repoPath}\t0\tok\tfeat/b-${i}\torigin/feat/b-${i}\t1\t0\t${dirtyCount}\t0\thttps://example.test/acme/repo-${i}.git`,
    );
  }
  if (hasMarker) {
    lines.push(TRUNCATED_MARKER);
  }
  return lines.join("\n");
}

function assertWorkspaceDirtyBounds(
  ws: {
    readonly repoSlug?: string | undefined;
    readonly dirtyCount: number;
    readonly dirtyPaths?: readonly string[] | undefined;
    readonly dirtyPathsTruncated?: boolean | undefined;
  },
  dirtyLimit: number | undefined,
): void {
  assert.match(ws.repoSlug ?? "", /^acme\/repo-\d+$/);
  if (dirtyLimit === undefined) {
    assert.equal(ws.dirtyPaths, undefined);
    return;
  }
  const actualCount = ws.dirtyPaths?.length ?? 0;
  assert.ok(actualCount <= dirtyLimit);
  assert.equal(ws.dirtyPathsTruncated, ws.dirtyCount > actualCount);
}

describe("porcelain and remote parser Narrow-PBT", () => {
  it("never exceeds maxRepos and always sets truncated=true on overflow or marker", () => {
    const rng = mulberry32(0x13579bdf);

    for (let trial = 0; trial < 100; trial += 1) {
      const maxRepos = 1 + Math.floor(rng() * 15);
      const repoCount = Math.floor(rng() * 25);
      const hasMarker = rng() < 0.25;
      const dirtyLimit = rng() > 0.5 ? 1 + Math.floor(rng() * 5) : undefined;
      const stdout = buildRemoteFixture(rng, repoCount, hasMarker);

      const parsed = parseRemoteOutput(stdout, maxRepos, dirtyLimit);
      assert.ok(parsed.workspaces.length <= maxRepos);
      assert.equal(parsed.workspaces.length, Math.min(repoCount, maxRepos));
      assert.equal(parsed.truncated, hasMarker || repoCount > maxRepos);
      for (const ws of parsed.workspaces) {
        assertWorkspaceDirtyBounds(ws, dirtyLimit);
      }
    }
  });

  it("bounds dirtyPaths and preserves counts in parsePorcelainBlock", () => {
    const rng = mulberry32(0x2468ace0);

    for (let trial = 0; trial < 60; trial += 1) {
      const dirtyCount = Math.floor(rng() * 12);
      const limit = 1 + Math.floor(rng() * 6);
      const lines = [
        "# branch.head feat/demo",
        "# branch.upstream origin/feat/demo",
        `# branch.ab +${trial % 5} -${trial % 3}`,
        ...Array.from({ length: dirtyCount }, (_, i) => `? file-${i}.ts`),
      ];
      const summary = parsePorcelainBlock("/srv/repos/demo", false, lines, {
        dirtyPathLimit: limit,
      });
      assert.equal(summary.dirtyCount, dirtyCount);
      assert.equal(summary.dirtyPaths?.length, Math.min(dirtyCount, limit));
      assert.equal(summary.dirtyPathsTruncated, dirtyCount > limit);
    }
  });
});

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { askGit } from "../run.ts";
import { keepTimes, longestFirst, readTimes } from "./measured-times.ts";

const folders = ["libraries/kite", "libraries/wind", "tools/anchor", "tools/buoy"];
const orderWith = (times: Record<string, number>): string[] =>
  longestFirst(
    folders.map((folder) => ({ folder })),
    times,
  ).map(({ folder }) => folder);

test("the longest module starts first, and one without a time before all others", () => {
  const times = { "libraries/kite": 5, "libraries/wind": 900, "tools/buoy": 70 };
  assert.deepEqual(orderWith(times), [
    "tools/anchor",
    "libraries/wind",
    "tools/buoy",
    "libraries/kite",
  ]);
  assert.deepEqual(orderWith({}), folders);
});

test("all worktrees of a clone share the times, and a broken file is as good as none", () => {
  const folder = mkdtempSync(join(tmpdir(), "times-"));
  try {
    const [clone, worktree] = [join(folder, "clone"), join(folder, "worktree")];
    askGit(folder, "init", "--quiet", clone);
    askGit(clone, "worktree", "add", "--quiet", "--orphan", worktree);
    keepTimes(clone, { "tools/anchor": 5, "tools/buoy": 70 });
    keepTimes(worktree, { "tools/anchor": 8 });
    assert.deepEqual(readTimes(clone), { "tools/anchor": 8, "tools/buoy": 70 });

    const kept = join(clone, ".git/check-times.json");
    writeFileSync(kept, '{ "tools/anchor": "long", "tools/buoy": 70 }');
    assert.deepEqual(readTimes(worktree), { "tools/buoy": 70 });
    writeFileSync(kept, "{");
    assert.deepEqual(readTimes(worktree), {});
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("a place that refuses the times does not stop the linter", () => {
  const clone = mkdtempSync(join(tmpdir(), "times-"));
  try {
    askGit(clone, "init", "--quiet");
    mkdirSync(join(clone, ".git/check-times.json"));
    assert.doesNotThrow(() => keepTimes(clone, { "tools/anchor": 5 }));
  } finally {
    rmSync(clone, { recursive: true, force: true });
  }
});

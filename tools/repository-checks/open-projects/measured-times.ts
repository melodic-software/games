import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Piece } from "../repository.ts";
import { askGit } from "../run.ts";

/** How many milliseconds each part took when it last passed, by its folder. */
export type Times = Readonly<Record<string, number>>;

// Why: a new worktree is made for each change, so the times lie where all worktrees of a clone find them.
const fileOf = (root: string): string =>
  join(
    askGit(root, "rev-parse", "--path-format=absolute", "--git-common-dir").trim(),
    "check-times.json",
  );

/** Times only decide the order, so without them, or with a broken file, everything still runs. */
export function readTimes(root: string): Times {
  const path = fileOf(root);
  try {
    const kept: unknown = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
    return Object.fromEntries(
      Object.entries(kept ?? {}).filter(([, time]) => Number.isFinite(time)),
    );
  } catch {
    return {};
  }
}

export function keepTimes(root: string, measured: Times): void {
  const path = fileOf(root);
  const next = `${path}.${process.pid}`;
  try {
    writeFileSync(next, JSON.stringify({ ...readTimes(root), ...measured }, undefined, 2));
    renameSync(next, path);
  } catch {
    // Why: some sandboxes forbid writing into .git, and that says nothing about the code.
  }
}

/** A long part that starts last keeps everybody waiting. One without a time may be long, so it goes first. */
export const longestFirst = <Tested extends Pick<Piece, "folder">>(
  pieces: readonly Tested[],
  times: Times,
): Tested[] => {
  const timeOf = ({ folder }: Tested): number => times[folder] ?? Number.MAX_VALUE;
  return pieces.toSorted((one, other) => timeOf(other) - timeOf(one));
};

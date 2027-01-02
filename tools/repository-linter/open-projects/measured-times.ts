import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Target } from "../repository.ts";
import { askGit } from "../run.ts";

export type MillisecondsByFolder = Readonly<Record<string, number>>;

const fileOf = (root: string): string =>
  join(
    askGit(root, "rev-parse", "--path-format=absolute", "--git-common-dir").trim(),
    "check-times.json",
  );

/** Times only decide the order, so without them, or with a broken file, everything still runs. */
export function readTimes(root: string): MillisecondsByFolder {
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

export function keepTimes(root: string, measured: MillisecondsByFolder): void {
  const path = fileOf(root);
  const next = `${path}.${process.pid}`;
  try {
    writeFileSync(next, JSON.stringify({ ...readTimes(root), ...measured }, undefined, 2));
    renameSync(next, path);
  } catch {
    return;
  }
}

export const longestFirst = <Tested extends Pick<Target, "folder">>(
  targets: readonly Tested[],
  times: MillisecondsByFolder,
): Tested[] => {
  const timeOf = ({ folder }: Tested): number => times[folder] ?? Number.MAX_VALUE;
  return targets.toSorted((one, other) => timeOf(other) - timeOf(one));
};

import type { Forbidden } from "../engine.ts";
import type { Report } from "../report.ts";
import type { Repository } from "../repository.ts";
import { askGit, run } from "../run.ts";
import { sizeLimit } from "./assets.ts";
import { forbiddenIn, whatIsForbidden, whatIsPersonal } from "./publishing.ts";

interface OldFile {
  readonly path: string;
  readonly id: string;
  readonly commit: string;
  readonly megabytes: number;
}

/** A push publishes every commit, not only the last one. */
export function checkHistory(repository: Repository, report: Report): void {
  const list = forbiddenIn(repository);
  for (const file of olderFiles(repository.root)) {
    const what = whatIsWrong(repository, file, list);
    if (what) {
      report.refuse(
        `${file.path} in commit ${file.commit.slice(0, 8)}`,
        `${what}. Deleting it later does not take it out of the history`,
        "Do not push. Make the commits again without it, for example with: git reset --soft origin/main",
      );
    }
  }
}

function whatIsWrong(repository: Repository, file: OldFile, list: Forbidden[]): string | undefined {
  const { path, id, megabytes } = file;
  const limit = sizeLimit(repository, path);
  if (megabytes > limit) {
    return `is ${megabytes.toFixed(1)} MB, and the limit is ${limit} MB`;
  }
  const bytes = readOldFile(repository.root, id);
  const isGame = repository.everyoneCanRead && /(^|\/)game\.json$/.test(path);
  if (isGame && /"mayBeSold"\s*:\s*true/.test(bytes)) {
    return "said that the game may be sold";
  }
  return (whatIsForbidden(path, { bytes, list }) ?? whatIsPersonal(path, bytes))?.what;
}

export const hasCommits = (root: string): boolean =>
  run("git", ["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: root }).status === 0;

export const readOldFile = (root: string, id: string): string =>
  run("git", ["cat-file", "blob", id], { cwd: root, encoding: "latin1" }).output;

/** What commits that were not pushed yet hold, apart from the files as they are now. */
export function olderFiles(root: string): OldFile[] {
  if (!hasCommits(root)) {
    return [];
  }
  const changed = new Set(askGit(root, "ls-files", "-z", "--modified").split("\0"));
  const now = askGit(root, "ls-files", "-z", "--stage")
    .split("\0")
    .map((line) => ({ id: line.split(" ")[1] ?? "", path: line.slice(line.indexOf("\t") + 1) }));
  const seen = new Set(now.filter(({ path }) => !changed.has(path)).map(({ id }) => id));
  const commits = askGit(root, "rev-list", "HEAD", "--not", "--remotes").split("\n");
  return commits.filter(Boolean).flatMap((commit) =>
    filesOf(root, commit).filter(({ id }) => {
      const isNew = !seen.has(id);
      seen.add(id);
      return isNew;
    }),
  );
}

const filesOf = (root: string, commit: string): OldFile[] =>
  askGit(root, "ls-tree", "-r", "-l", "-z", commit)
    .split("\0")
    .flatMap((line) => {
      const [, id = "", size = "", path = ""] =
        /^\d+ blob (\w+)\s+(\d+)\t([\s\S]+)$/.exec(line) ?? [];
      return id ? [{ path, id, commit, megabytes: Number(size) / 1_000_000 }] : [];
    });

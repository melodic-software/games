import type { Forbidden } from "../engine.ts";
import { howToTakeOutOfHistory, notPushed, placeInHistory } from "../outgoing-commits.ts";
import type { Report } from "../report.ts";
import type { Repository } from "../repository.ts";
import { askGit, run } from "../run.ts";
import { megabyte, sizeLimit } from "./assets.ts";
import { forbiddenIn, gameFile, whatIsForbidden, whatIsPersonal } from "./publishing.ts";

interface OldFile {
  readonly path: string;
  readonly id: string;
  readonly commit: string;
  readonly megabytes: number;
}

/** A push publishes every commit, not only the last one. */
export function checkHistory(repository: Repository, report: Report): void {
  const list = forbiddenIn(repository);
  for (const file of olderFiles(repository)) {
    const what = whatIsWrong(repository, file, list);
    if (what) {
      report.refuse(
        placeInHistory(file.path, file.commit),
        `${what}. Deleting it later does not take it out of the history`,
        howToTakeOutOfHistory,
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
  const isGame = repository.everyoneCanRead && gameFile.test(path);
  if (isGame && /"mayBeSold"\s*:\s*true/.test(bytes)) {
    return "said that the game may be sold";
  }
  return (whatIsForbidden(path, { bytes, list }) ?? whatIsPersonal(path, bytes))?.what;
}

export const readOldFile = (root: string, id: string): string =>
  run("git", ["cat-file", "blob", id], { cwd: root, encoding: "latin1" }).output;

const keyOf = ({ id, path }: Pick<OldFile, "id" | "path">): string => `${id} ${path}`;

const alreadyFound = new WeakMap<Repository, OldFile[]>();

/**
 * What a push would publish beside the files as they are now. A file that only got another name counts
 * under its old one too, because that name goes along.
 */
export function olderFiles(repository: Repository): OldFile[] {
  const found = alreadyFound.get(repository) ?? findOlderFiles(repository);
  alreadyFound.set(repository, found);
  return found;
}

function findOlderFiles({ root, outgoing }: Repository): OldFile[] {
  if (outgoing.tips.length === 0) {
    return [];
  }
  const commits = askGit(root, "rev-list", "--boundary", ...notPushed(outgoing))
    .split("\n")
    .filter(Boolean);
  const isPublished = (commit: string): boolean => commit.startsWith("-");
  const published = commits.filter(isPublished).flatMap((commit) => filesOf(root, commit.slice(1)));
  const seen = new Set([...filesNow(root), ...published].map(keyOf));
  return commits
    .filter((commit) => !isPublished(commit))
    .flatMap((commit) =>
      filesOf(root, commit).filter((file) => {
        const isNew = !seen.has(keyOf(file));
        seen.add(keyOf(file));
        return isNew;
      }),
    );
}

function filesNow(root: string): Pick<OldFile, "id" | "path">[] {
  const changed = new Set(askGit(root, "ls-files", "-z", "--modified").split("\0"));
  return askGit(root, "ls-files", "-z", "--stage")
    .split("\0")
    .map((line) => ({ id: line.split(" ")[1] ?? "", path: line.slice(line.indexOf("\t") + 1) }))
    .filter(({ path }) => !changed.has(path));
}

const filesOf = (root: string, commit: string): OldFile[] =>
  askGit(root, "ls-tree", "-r", "-l", "-z", commit)
    .split("\0")
    .flatMap((line) => {
      const [, id = "", size = "", path = ""] =
        /^\d+ blob (\w+)\s+(\d+)\t([\s\S]+)$/.exec(line) ?? [];
      return id ? [{ path, id, commit, megabytes: Number(size) / megabyte }] : [];
    });

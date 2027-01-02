import { askGit, run } from "./run.ts";

/** What the next push would publish. */
export interface Outgoing {
  readonly branches: readonly string[];
  /** Where each branch ends. Every commit on the way there that is on no server yet goes along. */
  readonly tips: readonly string[];
}

export const onlyTheBranch = (root: string): Outgoing => ({
  branches: [askGit(root, "branch", "--show-current").trim()],
  tips: [],
});

export function whatIsCheckedOut(root: string): Outgoing {
  const { status } = run("git", ["rev-parse", "--verify", "--quiet", "HEAD"], { cwd: root });
  return { ...onlyTheBranch(root), tips: status === 0 ? ["HEAD"] : [] };
}

/** Git tells its hook, for each branch: its name here, its commit here, its name there, its commit there. */
export function readPush(told: string): Outgoing {
  const pushed = told
    .split("\n")
    .map((line) => line.split(" "))
    .filter(([, tip = ""]) => /[^0]/.test(tip));
  return {
    branches: pushed.map(([, , there = ""]) => there),
    tips: pushed.map(([, tip = ""]) => tip),
  };
}

/** Says to Git which commits are meant: those that no server has yet. */
export const notPushed = ({ tips }: Outgoing): string[] => [...tips, "--not", "--remotes"];

const lengthOfShortCommit = 8;
const shortCommit = (commit: string): string => commit.slice(0, lengthOfShortCommit);
export const placeInHistory = (path: string, commit: string): string =>
  `${path} in commit ${shortCommit(commit)}`;

function askForCommit(root: string, ...words: string[]): string | undefined {
  const { status, output } = run("git", words, { cwd: root });
  return status === 0 ? output.trim() : undefined;
}

const commitOf = (root: string, name: string): string | undefined =>
  askForCommit(root, "rev-parse", "--verify", "--quiet", `${name}^{commit}`);

/** The rules read the working tree, so they cannot judge a tip that is not checked out. */
export const tipsElsewhere = (root: string, { tips }: Outgoing): string[] => {
  const here = commitOf(root, "HEAD");
  return tips.filter((tip) => commitOf(root, tip) !== here).map(shortCommit);
};

/** Git names the default branch of a remote this way: https://git-scm.com/docs/git-remote#Documentation/git-remote.txt-set-head */
const defaultBranch = "refs/remotes/origin/HEAD";

/** Each path that a pushed branch changes, also a deleted one and both names of a renamed one. */
export function changedByPush(root: string, { tips }: Outgoing): string[] | undefined {
  const paths = new Set<string>();
  for (const tip of tips) {
    const base = askForCommit(root, "merge-base", defaultBranch, tip);
    if (base === undefined) {
      return undefined;
    }
    const changed = askGit(root, "diff", "--name-only", "--no-renames", "-z", base, tip, "--");
    for (const path of changed.split("\0").filter(Boolean)) {
      paths.add(path);
    }
  }
  return [...paths];
}

export const howToTakeOutOfHistory =
  "Do not push. Make the commits again without it, for example with: git reset --soft origin/main";

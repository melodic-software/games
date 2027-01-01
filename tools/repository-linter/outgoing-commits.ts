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
export const placeInHistory = (path: string, commit: string): string =>
  `${path} in commit ${commit.slice(0, lengthOfShortCommit)}`;

export const howToTakeOutOfHistory =
  "Do not push. Make the commits again without it, for example with: git reset --soft origin/main";

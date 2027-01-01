import { formatDiagnosticError } from "@melodic-software/github-cli";

import { MAX_COMPARED_FILES, MAX_COMPARED_PULL_REQUESTS } from "./config.ts";
import type { GitHubPort, OpenPullRequest, OpenPullRequestList } from "./port-types.ts";

const MAX_LISTED_SHARED_PATHS = 20;
const URL_PATTERN = /\b[a-z][a-z0-9+.-]*:\/\/[^\s"'`<>]+/gi;
const TOKEN_SEPARATORS = /\]\(|[\s"'`<>|,;:#=“”‘’«»–—…]+/;
const SURROUNDING_MARKS = /^\*+|[*.!?]+$/g;
const BRACKET_PAIRS = [
  ["(", ")"],
  ["[", "]"],
  ["{", "}"],
] as const;
const ROOT_PREFIX = /^(?:\.?\/)+/;
const FILE_EXTENSION = /\.[a-z][a-z0-9_]*$/i;

interface OverlappingPullRequest {
  readonly number: number;
  readonly title: string;
  readonly isDraft: boolean;
  readonly sharedPaths: readonly string[];
}

export type OverlappingWork =
  | {
      readonly lookup: "done";
      readonly pullRequests: readonly OverlappingPullRequest[];
      readonly comparedPaths: readonly string[];
      readonly comparedPullRequests: number;
      readonly limitsReached: readonly string[];
      readonly graphqlPoints?: number | undefined;
    }
  | { readonly lookup: "failed" | "skipped"; readonly reason: string };

function isBalanced(text: string, open: string, close: string): boolean {
  let depth = 0;
  for (const character of text) {
    if (character === open) {
      depth += 1;
    } else if (character === close) {
      depth -= 1;
    }
    if (depth < 0) {
      return false;
    }
  }
  return depth === 0;
}

function removeSurroundingBracket(text: string): string {
  for (const [open, close] of BRACKET_PAIRS) {
    const isOpened = text.startsWith(open);
    const isClosed = text.endsWith(close);
    if (isOpened && isClosed && isBalanced(text.slice(1, -1), open, close)) {
      return text.slice(1, -1);
    }
    if ((isOpened || isClosed) && !isBalanced(text, open, close)) {
      return isOpened ? text.slice(1) : text.slice(0, -1);
    }
  }
  return text;
}

function toRepositoryPath(token: string): string {
  const inner = removeSurroundingBracket(token.replace(SURROUNDING_MARKS, ""));
  return inner === token ? token.replace(ROOT_PREFIX, "") : toRepositoryPath(inner);
}

function findPossiblePaths(task: string): readonly string[] {
  const paths = task
    .replace(URL_PATTERN, " ")
    .split(TOKEN_SEPARATORS)
    .map(toRepositoryPath)
    .filter((path) => !path.includes("*") && (path.includes("/") || FILE_EXTENSION.test(path)));
  return [...new Set(paths)];
}

function isNamedBy(possiblePath: string, file: string): boolean {
  if (possiblePath.endsWith("/")) {
    return file.startsWith(possiblePath);
  }
  if (possiblePath.includes("/")) {
    return file === possiblePath || file.startsWith(`${possiblePath}/`);
  }
  return file === possiblePath || file.endsWith(`/${possiblePath}`);
}

const toNumberList = (pullRequests: readonly { readonly number: number }[]): string =>
  pullRequests.map(({ number }) => `#${number}`).join(", ");

function comparePullRequests(
  possiblePaths: readonly string[],
  { total, pullRequests, graphqlPoints }: OpenPullRequestList,
): OverlappingWork {
  const matches = pullRequests
    .map(({ number, title, isDraft, files }: OpenPullRequest) => ({
      number,
      title,
      isDraft,
      sharedPaths: files.filter((file) => possiblePaths.some((path) => isNamedBy(path, file))),
    }))
    .filter(({ sharedPaths }) => sharedPaths.length > 0);
  const partlyRead = pullRequests.filter(({ hasAllFiles }) => !hasAllFiles);
  const partlyListed = matches.filter(
    ({ sharedPaths }) => sharedPaths.length > MAX_LISTED_SHARED_PATHS,
  );
  return {
    lookup: "done",
    pullRequests: matches.map((match) => ({
      ...match,
      sharedPaths: match.sharedPaths.slice(0, MAX_LISTED_SHARED_PATHS),
    })),
    comparedPaths: possiblePaths,
    comparedPullRequests: pullRequests.length,
    limitsReached: [
      ...(total > pullRequests.length
        ? [
            `Compared only ${pullRequests.length} of ${total} open pull requests, the last updated ones. The limit is ${MAX_COMPARED_PULL_REQUESTS}.`,
          ]
        : []),
      ...(partlyRead.length > 0
        ? [
            `Compared only some files of ${toNumberList(partlyRead)}. The limit is ${MAX_COMPARED_FILES} files for each pull request.`,
          ]
        : []),
      ...(partlyListed.length > 0
        ? [
            `Listed only the first ${MAX_LISTED_SHARED_PATHS} shared paths of ${toNumberList(partlyListed)}.`,
          ]
        : []),
    ],
    graphqlPoints,
  };
}

export async function findOverlappingWork(
  github: Pick<GitHubPort, "listOpenPullRequests">,
  request: { readonly repository: string; readonly task: string },
): Promise<OverlappingWork> {
  const possiblePaths = findPossiblePaths(request.task);
  if (possiblePaths.length === 0) {
    return { lookup: "skipped", reason: "The task names no file or folder to compare." };
  }
  try {
    const openPullRequests = await github.listOpenPullRequests({ repository: request.repository });
    return comparePullRequests(possiblePaths, openPullRequests);
  } catch (error) {
    return { lookup: "failed", reason: formatDiagnosticError(error).error };
  }
}

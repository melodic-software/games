import type { TargetConfig } from "./config-types.ts";
import { FILTER_SKIP_REASON } from "./git-policy-constants.ts";
import { parsePorcelainPath } from "./porcelain-path.ts";

export const DEFAULT_MAX_REPOS = 250;
export const MAX_REPOS_LIMIT = 500;
export const DEFAULT_MAX_DIRTY_PATHS = 25;
export const MAX_DIRTY_PATHS = 100;
export const TRUNCATED_MARKER = "===TRUNCATED===";

const DEFAULT_BRANCHES = new Set(["main", "master"]);

export interface RepoLocation {
  readonly path: string;
  readonly isWorktree: boolean;
}

export interface GitWorkspaceSummary {
  readonly path: string;
  readonly repoSlug?: string | undefined;
  readonly branch: string;
  readonly upstream?: string | undefined;
  readonly ahead: number;
  readonly behind: number;
  readonly dirtyCount: number;
  readonly dirtyPaths?: readonly string[] | undefined;
  readonly dirtyPathsTruncated?: boolean | undefined;
  readonly goneBranchCount?: number | undefined;
  readonly isDetached: boolean;
  readonly isWorktree: boolean;
  readonly skippedReason?: string | undefined;
  readonly error?: string | undefined;
}

export interface GitWorkspacesResult {
  readonly target: string;
  readonly online: boolean;
  readonly durationMs: number;
  readonly partial?: boolean | undefined;
  readonly error?: string | undefined;
  readonly truncated: boolean;
  readonly scannedCount: number;
  readonly failedCount: number;
  readonly unavailableRoots?: readonly string[] | undefined;
  readonly workspaces: readonly GitWorkspaceSummary[];
}

function isInterestingWorkspace(ws: GitWorkspaceSummary): boolean {
  return (
    ws.error !== undefined ||
    ws.skippedReason !== undefined ||
    ws.dirtyCount > 0 ||
    ws.ahead > 0 ||
    ws.behind > 0 ||
    (ws.goneBranchCount ?? 0) > 0 ||
    ws.isDetached ||
    ws.isWorktree ||
    !DEFAULT_BRANCHES.has(ws.branch)
  );
}

export function dirtyPathFields(
  dirtyLines: readonly string[],
  dirtyCount: number,
  limit: number | undefined,
): Pick<GitWorkspaceSummary, "dirtyPaths" | "dirtyPathsTruncated"> {
  if (limit === undefined) {
    return {};
  }
  const dirtyPaths = dirtyLines.slice(0, limit).flatMap((line) => parsePorcelainPath(line) ?? []);
  return { dirtyPaths, dirtyPathsTruncated: dirtyCount > dirtyPaths.length };
}

interface PorcelainState {
  branch: string;
  upstream?: string | undefined;
  ahead: number;
  behind: number;
  dirtyCount: number;
  readonly dirtyLines: string[];
}

function applyPorcelainLine(line: string, state: PorcelainState): void {
  if (line.startsWith("# branch.head ")) {
    state.branch = line.slice("# branch.head ".length).trim();
    return;
  }
  if (line.startsWith("# branch.upstream ")) {
    state.upstream = line.slice("# branch.upstream ".length).trim();
    return;
  }
  if (line.startsWith("# branch.ab ")) {
    const match = /\+(\d+)\s+-(\d+)/.exec(line);
    if (match !== null) {
      state.ahead = Number(match[1]) || 0;
      state.behind = Number(match[2]) || 0;
    }
    return;
  }
  if (!line.startsWith("#") && line.trim() !== "") {
    state.dirtyCount += 1;
    state.dirtyLines.push(line);
  }
}

export function parsePorcelainBlock(
  repoPath: string,
  isWorktree: boolean,
  lines: readonly string[],
  meta?: {
    readonly goneBranchCount?: number | undefined;
    readonly repoSlug?: string | undefined;
    readonly dirtyPathLimit?: number | undefined;
  },
): GitWorkspaceSummary {
  const state: PorcelainState = {
    branch: "(unknown)",
    ahead: 0,
    behind: 0,
    dirtyCount: 0,
    dirtyLines: [],
  };

  for (const line of lines) {
    applyPorcelainLine(line, state);
  }

  return {
    path: repoPath,
    ...(meta?.repoSlug === undefined ? {} : { repoSlug: meta.repoSlug }),
    branch: state.branch,
    ...(state.upstream === undefined ? {} : { upstream: state.upstream }),
    ahead: state.ahead,
    behind: state.behind,
    dirtyCount: state.dirtyCount,
    ...dirtyPathFields(state.dirtyLines, state.dirtyCount, meta?.dirtyPathLimit),
    ...(meta?.goneBranchCount === undefined ? {} : { goneBranchCount: meta.goneBranchCount }),
    isDetached: state.branch === "(detached)",
    isWorktree,
  };
}

function emptySummary(item: RepoLocation, branch: string, repoSlug?: string): GitWorkspaceSummary {
  return {
    path: item.path,
    ...(repoSlug === undefined ? {} : { repoSlug }),
    branch,
    ahead: 0,
    behind: 0,
    dirtyCount: 0,
    isDetached: false,
    isWorktree: item.isWorktree,
  };
}

export function makeErrorSummary(
  item: RepoLocation,
  error: string,
  repoSlug?: string,
): GitWorkspaceSummary {
  return { ...emptySummary(item, "(error)", repoSlug), error };
}

export function makeSkippedSummary(
  item: RepoLocation,
  reason = FILTER_SKIP_REASON,
  repoSlug?: string,
): GitWorkspaceSummary {
  return { ...emptySummary(item, "(skipped)", repoSlug), skippedReason: reason };
}

export function collectRoots(target: TargetConfig): string[] {
  const roots = new Set<string>();
  for (const root of [target.reposRoot, ...target.worktreeRoots]) {
    if (root === undefined) {
      continue;
    }
    const trimmed = root.replace(/[\\/]+$/, "");
    roots.add(
      trimmed === "" || /^[A-Za-z]:$/.test(trimmed) ? root.slice(0, trimmed.length + 1) : trimmed,
    );
  }
  return [...roots];
}

export function finalizeWorkspaceResult(
  target: TargetConfig,
  all: GitWorkspaceSummary[],
  unavailableRoots: readonly string[],
  meta: {
    readonly includeClean: boolean;
    readonly durationMs: number;
    readonly truncated: boolean;
    readonly error?: string | undefined;
  },
): GitWorkspacesResult {
  all.sort((a, b) => a.path.localeCompare(b.path));
  const workspaces = meta.includeClean ? all : all.filter(isInterestingWorkspace);
  const failedCount = all.filter((w) => w.error !== undefined).length;
  return {
    target: target.name,
    online: true,
    durationMs: meta.durationMs,
    ...(meta.truncated || meta.error !== undefined ? { partial: true } : {}),
    ...(meta.error === undefined ? {} : { error: meta.error }),
    truncated: meta.truncated,
    scannedCount: all.length,
    failedCount,
    ...(unavailableRoots.length === 0 ? {} : { unavailableRoots }),
    workspaces,
  };
}

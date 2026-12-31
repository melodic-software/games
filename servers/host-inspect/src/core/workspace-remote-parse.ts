import {
  BARE_CHECKOUT_KIND,
  bareCheckoutError,
  FILTER_SKIP_REASON,
  UNSAFE_CROSS_USER_CONFIG_REASON,
} from "./git-policy-constants.ts";
import {
  dirtyPathFields,
  type GitWorkspaceSummary,
  makeErrorSummary,
  makeSkippedSummary,
  TRUNCATED_MARKER,
} from "./porcelain.ts";
import { parseRepoSlugOrUrl } from "./repo-slug.ts";

const DIRTY_LINE_PREFIX = "===DIRTY===\t";

function parseOkRow(
  parts: readonly string[],
  repoPath: string,
  isWorktree: boolean,
  dirtyLines: readonly string[],
  dirtyPathLimit: number | undefined,
): GitWorkspaceSummary {
  const branch = parts[4] || "(unknown)";
  const upstream = parts[5] || undefined;
  const goneRaw = (parts[9] ?? "").trim();
  const parsedGone = goneRaw === "" ? undefined : Number(goneRaw);
  const goneBranchCount =
    !isWorktree && parsedGone !== undefined && Number.isFinite(parsedGone) ? parsedGone : undefined;
  const dirtyCount = Number(parts[8]) || 0;
  const repoSlug = parseRepoSlugOrUrl(parts[10]);
  return {
    path: repoPath,
    ...(repoSlug === undefined ? {} : { repoSlug }),
    branch,
    ...(upstream === undefined ? {} : { upstream }),
    ahead: Number(parts[6]) || 0,
    behind: Number(parts[7]) || 0,
    dirtyCount,
    ...dirtyPathFields(dirtyLines, dirtyCount, dirtyPathLimit),
    ...(goneBranchCount === undefined ? {} : { goneBranchCount }),
    isDetached: branch === "(detached)",
    isWorktree,
  };
}

function parseSummaryLine(
  line: string,
  dirtyLinesByRepo: ReadonlyMap<string, readonly string[]>,
  dirtyPathLimit: number | undefined,
): GitWorkspaceSummary | undefined {
  const parts = line.split("\t");
  if (parts.length < 10 || parts[0] !== "===REPO===") {
    return undefined;
  }
  const repoPath = parts[1] ?? "";
  if (repoPath === "") {
    return undefined;
  }
  const isWorktree = parts[2] === "1";
  const statusKind = parts[3] ?? "ok";
  const repoSlug = parseRepoSlugOrUrl(parts[10]);
  if (statusKind === "filter") {
    return makeSkippedSummary({ path: repoPath, isWorktree }, FILTER_SKIP_REASON, repoSlug);
  }
  if (statusKind === "unsafe-config") {
    return makeSkippedSummary(
      { path: repoPath, isWorktree },
      UNSAFE_CROSS_USER_CONFIG_REASON,
      repoSlug,
    );
  }
  if (statusKind === BARE_CHECKOUT_KIND) {
    return makeErrorSummary({ path: repoPath, isWorktree }, bareCheckoutError(parts[11]), repoSlug);
  }
  if (statusKind !== "ok") {
    return makeErrorSummary({ path: repoPath, isWorktree }, `git probe failed (${statusKind})`);
  }
  return parseOkRow(
    parts,
    repoPath,
    isWorktree,
    dirtyLinesByRepo.get(repoPath) ?? [],
    dirtyPathLimit,
  );
}

// Invariant: rename lines contain a second TAB after the new path, so split once.
function collectDirtyLine(line: string, dirtyLinesByRepo: Map<string, string[]>): void {
  const rest = line.slice(DIRTY_LINE_PREFIX.length);
  const tab = rest.indexOf("\t");
  if (tab === -1) {
    return;
  }
  const repoPath = rest.slice(0, tab);
  const lines = dirtyLinesByRepo.get(repoPath) ?? [];
  lines.push(rest.slice(tab + 1));
  dirtyLinesByRepo.set(repoPath, lines);
}

interface RemoteParseState {
  readonly workspaces: GitWorkspaceSummary[];
  readonly unavailableRoots: string[];
  readonly dirtyLinesByRepo: Map<string, string[]>;
  readonly maxRepos: number;
  readonly dirtyPathLimit: number | undefined;
  truncated: boolean;
}

function applyRemoteLine(line: string, state: RemoteParseState): void {
  if (line.startsWith(DIRTY_LINE_PREFIX)) {
    collectDirtyLine(line, state.dirtyLinesByRepo);
    return;
  }
  if (line === TRUNCATED_MARKER) {
    state.truncated = true;
    return;
  }
  if (line.startsWith("===UNAVAILABLE===\t")) {
    const root = line.slice("===UNAVAILABLE===\t".length).trim();
    if (root !== "") {
      state.unavailableRoots.push(root);
    }
    return;
  }
  const summary = parseSummaryLine(line, state.dirtyLinesByRepo, state.dirtyPathLimit);
  if (summary === undefined) {
    return;
  }
  if (state.workspaces.length < state.maxRepos) {
    state.workspaces.push(summary);
  } else {
    state.truncated = true;
  }
}

export function parseRemoteOutput(
  stdout: string,
  maxRepos: number,
  dirtyPathLimit: number | undefined,
): {
  readonly workspaces: GitWorkspaceSummary[];
  readonly unavailableRoots: string[];
  readonly truncated: boolean;
} {
  const state: RemoteParseState = {
    workspaces: [],
    unavailableRoots: [],
    dirtyLinesByRepo: new Map<string, string[]>(),
    maxRepos,
    dirtyPathLimit,
    truncated: false,
  };
  for (const line of stdout.split(/\r?\n/)) {
    applyRemoteLine(line, state);
  }
  return {
    workspaces: state.workspaces,
    unavailableRoots: state.unavailableRoots,
    truncated: state.truncated,
  };
}

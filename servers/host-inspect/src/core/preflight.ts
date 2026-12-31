import type { TargetConfig } from "./config-types.ts";
import { DEFAULT_MAX_REPOS, type GitWorkspacesResult, MAX_REPOS_LIMIT } from "./porcelain.ts";
import { type ConfiguredRootEntry, classifyRepoSlugMatch } from "./preflight-match.ts";
import { deriveRepoSlugFromPath } from "./repo-slug.ts";

export const WORKSPACE_PROBE_SCHEMA_VERSION = "preflight.workspace-probe.v1";

export interface PreflightWorkspaceEntry {
  readonly host: string;
  readonly path: string;
  readonly repoSlug?: string | undefined;
  readonly branch: string;
  readonly upstream?: string | undefined;
  readonly ahead: number;
  readonly behind: number;
  readonly dirtyCount: number;
  readonly isWorktree: boolean;
  readonly isDetached?: boolean | undefined;
  readonly error?: string | undefined;
}

export interface PreflightProbeFailure {
  readonly source: string;
  readonly reason: string;
}

export interface PreflightWorkspaceProbeResponse {
  readonly schemaVersion: typeof WORKSPACE_PROBE_SCHEMA_VERSION;
  readonly workspaces: readonly PreflightWorkspaceEntry[];
  readonly failures: readonly PreflightProbeFailure[];
}

export interface TargetFilterMetadata {
  readonly roots: readonly ConfiguredRootEntry[];
  readonly hasConfiguredRoots: boolean;
}

export interface PreflightProbeMapOptions {
  readonly repoSlugFilter?: string | undefined;
  readonly targetMetaByName?: ReadonlyMap<string, TargetFilterMetadata> | undefined;
  readonly maxRepos?: number | undefined;
}

interface FilteredTargetResult {
  readonly result: GitWorkspacesResult;
  readonly entries: readonly PreflightWorkspaceEntry[];
  readonly omittedUnderivableCount: number;
}

function collectTargetFailures(
  result: GitWorkspacesResult,
  meta: TargetFilterMetadata | undefined,
  effectiveMaxRepos: number,
): PreflightProbeFailure[] {
  if (!result.online) {
    return [{ source: result.target, reason: result.error ?? "target offline" }];
  }
  const failures: PreflightProbeFailure[] = [];
  if (meta !== undefined && !meta.hasConfiguredRoots) {
    failures.push({ source: result.target, reason: "no repository roots configured" });
  }
  if (result.unavailableRoots !== undefined && result.unavailableRoots.length > 0) {
    failures.push({
      source: result.target,
      reason: `unavailable roots: ${result.unavailableRoots.join(", ")}`,
    });
  }
  if (result.truncated) {
    const advice =
      effectiveMaxRepos >= MAX_REPOS_LIMIT
        ? "narrow reposRoot or worktreeRoots, or split the target"
        : "raise --max-repos";
    failures.push({
      source: result.target,
      reason: `scan stopped at ${effectiveMaxRepos} repositories; ${advice}`,
    });
  }
  if (result.error !== undefined) {
    failures.push({ source: result.target, reason: result.error });
  } else if (result.failedCount > 0) {
    failures.push({
      source: result.target,
      reason: `${result.failedCount} repository probe(s) failed`,
    });
  }
  return failures;
}

function toPreflightWorkspaceEntry(
  host: string,
  ws: GitWorkspacesResult["workspaces"][number],
  repoSlug: string | undefined,
): PreflightWorkspaceEntry {
  const errDetail = ws.error ?? ws.skippedReason;
  return {
    host,
    path: ws.path,
    ...(repoSlug === undefined ? {} : { repoSlug }),
    branch: ws.branch,
    ...(ws.upstream === undefined ? {} : { upstream: ws.upstream }),
    ahead: ws.ahead,
    behind: ws.behind,
    dirtyCount: ws.dirtyCount,
    isWorktree: ws.isWorktree,
    ...(ws.isDetached ? { isDetached: true } : {}),
    ...(errDetail === undefined ? {} : { error: errDetail }),
  };
}

function filterSingleTargetWorkspaces(
  result: GitWorkspacesResult,
  repoSlugFilter: string | undefined,
  configuredRoots: readonly ConfiguredRootEntry[] | undefined,
): FilteredTargetResult {
  if (!result.online) {
    return { result, entries: [], omittedUnderivableCount: 0 };
  }
  const hasFilter = repoSlugFilter !== undefined && repoSlugFilter.trim() !== "";
  const matchedWorkspaces: GitWorkspacesResult["workspaces"][number][] = [];
  const entries: PreflightWorkspaceEntry[] = [];
  let omittedUnderivableCount = 0;

  for (const ws of result.workspaces) {
    const repoSlug = ws.repoSlug ?? deriveRepoSlugFromPath(ws.path);
    if (hasFilter) {
      const verdict = classifyRepoSlugMatch(ws.path, repoSlug, repoSlugFilter, configuredRoots);
      if (verdict === "mismatch") {
        continue;
      }
      if (verdict === "underivable") {
        omittedUnderivableCount += 1;
        continue;
      }
    }
    matchedWorkspaces.push(ws);
    entries.push(toPreflightWorkspaceEntry(result.target, ws, repoSlug));
  }

  return {
    result: hasFilter ? { ...result, workspaces: matchedWorkspaces } : result,
    entries,
    omittedUnderivableCount,
  };
}

export function buildTargetMetaByName(
  targets: readonly TargetConfig[],
): ReadonlyMap<string, TargetFilterMetadata> {
  const map = new Map<string, TargetFilterMetadata>();
  for (const target of targets) {
    const roots: ConfiguredRootEntry[] = [];
    if (target.reposRoot !== undefined) {
      roots.push({ path: target.reposRoot, kind: "repos" });
    }
    for (const wt of target.worktreeRoots) {
      if (!roots.some((entry) => entry.path === wt)) {
        roots.push({ path: wt, kind: "worktree" });
      }
    }
    map.set(target.name, { roots, hasConfiguredRoots: roots.length > 0 });
  }
  return map;
}

export function filterTargetResults(
  results: readonly GitWorkspacesResult[],
  repoSlugFilter: string | undefined,
  targetMetaByName?: ReadonlyMap<string, TargetFilterMetadata>,
): readonly FilteredTargetResult[] {
  return results.map((result) =>
    filterSingleTargetWorkspaces(
      result,
      repoSlugFilter,
      targetMetaByName?.get(result.target)?.roots,
    ),
  );
}

export function toPreflightWorkspaceProbeV1(
  results: readonly GitWorkspacesResult[],
  repoSlugFilterOrOptions?: string | PreflightProbeMapOptions,
): PreflightWorkspaceProbeResponse {
  const options: PreflightProbeMapOptions =
    typeof repoSlugFilterOrOptions === "string"
      ? { repoSlugFilter: repoSlugFilterOrOptions }
      : (repoSlugFilterOrOptions ?? {});
  const effectiveMaxRepos = options.maxRepos ?? DEFAULT_MAX_REPOS;
  const filtered = filterTargetResults(results, options.repoSlugFilter, options.targetMetaByName);
  const workspaces: PreflightWorkspaceEntry[] = [];
  const failures: PreflightProbeFailure[] = [];

  for (const item of filtered) {
    const meta = options.targetMetaByName?.get(item.result.target);
    failures.push(...collectTargetFailures(item.result, meta, effectiveMaxRepos));
    workspaces.push(...item.entries);
    if (item.omittedUnderivableCount > 0) {
      failures.push({
        source: item.result.target,
        reason: `${item.omittedUnderivableCount} workspace(s) omitted from --repo-slug filter (repo slug not derivable from path)`,
      });
    }
  }

  return { schemaVersion: WORKSPACE_PROBE_SCHEMA_VERSION, workspaces, failures };
}

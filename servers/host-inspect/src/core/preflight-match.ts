export type RepoSlugMatchResult = "match" | "mismatch" | "underivable";
type ConfiguredRootKind = "repos" | "worktree";

export interface ConfiguredRootEntry {
  readonly path: string;
  readonly kind: ConfiguredRootKind;
}

function normalizeSlashPath(value: string): string {
  return value
    .replaceAll("\\", "/")
    .replace(/(?<!\/)\/+$/, "")
    .toLowerCase();
}

function findRelativeSegments(
  workspacePath: string,
  roots: readonly ConfiguredRootEntry[] | undefined,
): { readonly segments: readonly string[]; readonly kind: ConfiguredRootKind } | undefined {
  const normalizedPath = normalizeSlashPath(workspacePath);
  if (roots !== undefined && roots.length > 0) {
    let best: ConfiguredRootEntry | undefined;
    let bestNorm = "";
    for (const entry of roots) {
      const normalizedRoot = normalizeSlashPath(entry.path);
      if (
        normalizedRoot.length > bestNorm.length &&
        (normalizedPath === normalizedRoot || normalizedPath.startsWith(`${normalizedRoot}/`))
      ) {
        best = entry;
        bestNorm = normalizedRoot;
      }
    }
    if (best === undefined) {
      return undefined;
    }
    const rel = normalizedPath.slice(bestNorm.length).replace(/^\/+/, "");
    return { segments: rel === "" ? [] : rel.split("/"), kind: best.kind };
  }
  const allSegments = normalizedPath.split("/").filter((segment) => segment !== "");
  const fallbackKind: ConfiguredRootKind = allSegments.includes("worktrees") ? "worktree" : "repos";
  return { segments: allSegments.slice(-2), kind: fallbackKind };
}

function hasConsecutivePair(segments: readonly string[], first: string, second: string): boolean {
  for (let i = 0; i < segments.length - 1; i += 1) {
    if (segments[i] === first && segments[i + 1] === second) {
      return true;
    }
  }
  return false;
}

function classifyWorktreeSegments(
  segments: readonly string[],
  repoName: string,
): RepoSlugMatchResult {
  if (segments.length === 2) {
    return segments[0] === repoName ? "match" : "mismatch";
  }
  if (segments.length >= 1) {
    return segments[0] === repoName ? "match" : "underivable";
  }
  return "underivable";
}

function classifyReposSegments(segments: readonly string[], repoName: string): RepoSlugMatchResult {
  if (segments.length === 2) {
    return "mismatch";
  }
  if (segments.length === 1 && segments[0] === repoName) {
    return "match";
  }
  return "underivable";
}

export function classifyRepoSlugMatch(
  workspacePath: string,
  derivedSlug: string | undefined,
  filterSlug: string,
  configuredRoots?: readonly ConfiguredRootEntry[],
): RepoSlugMatchResult {
  const normalizedFilter = filterSlug.trim().toLowerCase();
  if (normalizedFilter === "") {
    return "match";
  }
  if (derivedSlug !== undefined) {
    return derivedSlug.toLowerCase() === normalizedFilter ? "match" : "mismatch";
  }
  const filterParts = normalizedFilter.split("/").filter((part) => part !== "");
  const filterOwner = filterParts.length >= 2 ? filterParts.at(-2) : undefined;
  const repoName = filterParts.at(-1) ?? "";
  if (repoName === "") {
    return "mismatch";
  }
  const located = findRelativeSegments(workspacePath, configuredRoots);
  if (located === undefined || located.segments.length === 0) {
    return "underivable";
  }
  if (filterOwner !== undefined && hasConsecutivePair(located.segments, filterOwner, repoName)) {
    return "match";
  }
  return located.kind === "worktree"
    ? classifyWorktreeSegments(located.segments, repoName)
    : classifyReposSegments(located.segments, repoName);
}
